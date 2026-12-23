# Telefonul Miloi (Android, prin adb): copierea media WhatsApp + SMS de rezervă

Două scripturi Python 3.13, doar biblioteca standard. Nu instalează nimic și nu programează nimic: pornirea periodică (Task Scheduler) o hotărăște și o face omul, separat.
Testele folosesc un **adb fals** (`adb_fals.py`): nu ating telefonul și nu pornesc `adb.exe`.

| Fișier | Rol |
|---|---|
| `copiaza_media.py` | copiază pe server fișierele primite pe WhatsApp (calitatea originală), **doar citire** pe telefon |
| `alarma_sms.py` | trimite un SMS de rezervă unui singur destinatar când serverul nu are internet |
| `curata_media.py` | curăță pe server fișierele WhatsApp vechi (coș de 7 zile, apoi ștergere), după regula aprobată de owner pe 23.12.2026 |
| `telefon_comun.py` | apelul adb cu timeout și listă albă, citarea pentru shell-ul telefonului, lacătul, scrierea atomică; ora României vine din `scripts/wa/wa_jurnal.py` (același ajutător, nemodificat) |
| `adb_fals.py` | telefonul simulat pentru teste (JSON + jurnal al apelurilor) |
| `test_copiaza_media.py`, `test_alarma_sms.py`, `test_curata_media.py` | testele unittest |
| `mutanti_telefon.py` | strică pe rând fiecare poartă (pe o copie) și verifică că testele pică |

Adb-ul real se dă cu `--adb <cale către adb.exe>` sau prin variabila `TELEFON_ADB` (implicit `adb` din PATH); `--serial <id>` când sunt mai multe telefoane.

## A. `copiaza_media.py`

```
python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01 --proba      # doar listează ce ar copia, nu scrie nimic
python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01              # prima rulare: --de-la e obligatoriu
python -X utf8 scripts/telefon/copiaza_media.py                                 # rulările următoare: ține minte --de-la din manifest
   [--dest <dosar>] [--limita-mb 500] [--timeout-adb 120] [--leaga <arhiva.jsonl>] [--reverifica-zile 7]
```

- **Surse (listă fixă)** sub `/sdcard/Android/media/com.whatsapp/WhatsApp/Media`: `WhatsApp Documents`, `WhatsApp Images`, `WhatsApp Video`, `WhatsApp Voice Notes` (cu subdosare). Se sar `Sent`, `Private` și tot ce e ascuns (nume care încep cu „.”).
- **Destinație**: `<dest>\AAAA-LL-ZZ\<documente|imagini|video|vocale>\<nume>` (ziua = data modificării pe telefon, ora României). Implicit `C:\Users\Public\paw-data\telefon_miloi`.
- **Doar citire pe telefon**: orice apel adb trece printr-o poartă care acceptă exact `get-state`, `pull` din dosarul Media și trei forme de comandă (`find … -print0`, `stat -c '%s %Y %Z %i %y|%z' -- …`, `sha256sum -- …`). `push`, `rm`, `mv`, `input`, `am`, `find -delete` etc. sunt refuzate înainte să pornească vreun proces.
- **Numele de fișiere sunt conținut extern**: în shell-ul telefonului ajung doar citate între apostrofuri. Local primesc un nume Windows sigur (caractere interzise → `_`, nume rezervate `CON`/`NUL`/`COM1`… → prefix `_`, fără punct/spațiu final, cale ≤ 259 caractere cu extensia păstrată). La coliziune se adaugă `_<primele 8 din SHA-256>`.
- **Copierea**: SHA-256 pe telefon → `pull` într-un `.part` → mărime + SHA-256 local = telefon → `stat` din nou pe telefon (nemodificat) → redenumire atomică fără suprascriere → rând în `manifest.jsonl`. Un fișier care se schimbă pe parcurs nu intră în manifest și se reia la rularea următoare.
- **Manifest** `<dest>\manifest.jsonl`, doar adăugare: `sursa, tip, marime, mtime, mtime_ns, ctime, ctime_ns, inode, sha256, cale_locala, copiat_la, conversatie, legare, plasare, reverificat`.
- **Când un fișier e „deja copiat”** (identitatea din `stat`): aceeași sursă + mărime + mtime **cu nanosecunde** + ctime **cu nanosecunde** + inode. Un fișier înlocuit pe telefon primește alt ctime (orice scriere mută ctime-ul la „acum” și nu se poate pune înapoi ca mtime-ul), deci e copiat din nou ca versiune nouă (`<nume>_<sha8>`); cu nanosecundele ctime-ului se vede și o înlocuire în aceeași secundă cu copierea precedentă, în același inode. Pe telefonul real (măsurat 23.12.2026) `stat` dă nanosecunde pe ambele câmpuri.
  - În plus, prin `sha256sum` pe telefon (fără transfer) se reverifică la fiecare rulare: fișierele cu mtime din ultimele `--reverifica-zile` zile (implicit 7) și cele cu identitate incompletă (telefonul nu dă nanosecunde pe mtime SAU pe ctime, sau ctime / inode = 0). Alt conținut = copiat ca versiune nouă, cu avertisment; același conținut = sărit (`reverificate_neschimbate` în rezumat).
  - **Limita rămasă**: un fișier mai vechi de `--reverifica-zile` zile, înlocuit cu alt conținut de aceeași mărime și cu mtime și ctime (la nanosecundă) și inode identice, nu e observat. Pe un sistem de fișiere obișnuit asta cere ceasul sistemului dat înapoi sau acces de administrator; pe telefon trebuie probat că `stat` dă ctime și inode reale prin stratul de stocare al Android-ului (pasul 2 din probele de mai jos). Dacă nu le dă, identitatea e incompletă și fișierul e reverificat mereu prin SHA-256 (mai lent, dar corect).
  - Un rând de manifest în forma veche (fără `mtime_ns` / `ctime` / `ctime_ns` / `inode`) e nevalid: e spus ca avertisment, iar fișierul se recopiază (fără duplicat: același conținut deja la destinație e refolosit).
- **Destinația reală**: fiecare nivel (`<zi>`, `<tip>`, `.parti`) e creat pe rând și verificat imediat: trebuie să fie dosar adevărat (nu legătură simbolică / junction), iar calea rezolvată să stea sub rădăcina rezolvată. Chiar înainte de redenumirea `.part`-ului se reverifică dosarul și calea finală. Orice abatere = fișierul nu e scris (cod 4); `manifest.jsonl`, lacătul sau `.parti` ca legătură = refuz la pornire (cod 2), înainte de orice apel adb. Rămâne o fereastră de câteva milisecunde între ultima verificare și redenumire: o poate folosi doar cineva care scrie deja pe server în dosarul destinație.
- **Fișier dispărut** între listare și `stat` sau în timpul copierii: numărat (`disparute` în rezumat), scris în ieșire cu sursa, cod 4.
- **`--leaga <arhiva.jsonl>`** (opțional): rânduri `{"sha256": "<64 hex>", "conversatie": "<nume>"}`. Legarea se face DOAR pe SHA-256 identic și o singură conversație. Altfel rămâne `conversatie: null, legare: necunoscuta` (sau `necunoscuta_ambigua`). Nu se ghicește după oră sau nume. Arhiva grupurilor de azi nu are încă SHA-256 pentru atașamente, deci până atunci totul rămâne „necunoscută”.
- **Coduri de ieșire**: `0` ok · `2` argumente (inclusiv prima rulare fără `--de-la`, arhivă `--leaga` ilizibilă) · `3` telefon absent / neautorizat · `4` eroare parțială · `5` limita pe rulare atinsă · `6` altă instanță rulează. Dacă apar mai multe: 3 > 4 > 5.
- **Limite**: o singură instanță (lacăt de sistem pe `<dest>\.copiaza_media.lacat`), timeout pe fiecare apel adb (la `pull` și `sha256sum` se adaugă 1 secundă pe MiB), limită pe rulare (implicit 500 MB, fișierele cele mai vechi primele). Un fișier mai mare decât limita întreagă e sărit și raportat (codul 5), până se mărește `--limita-mb`.

## B. `alarma_sms.py`

```
python -X utf8 scripts/telefon/alarma_sms.py --config <fișier.json>                    # o verificare; spune doar ce ar face (stare simulată în <stare>.proba.json)
python -X utf8 scripts/telefon/alarma_sms.py --config <fișier.json> --activ           # o verificare reală; trimite dacă trec toate porțile
python -X utf8 scripts/telefon/alarma_sms.py --config <fișier.json> --proba-ecran --activ   # deschide compunerea și verifică ecranul, NU apasă Trimite
   [--stare <fișier.json>]   (implicit C:\Users\Public\paw-data\telefon_miloi\alarma_sms_stare.json)
```

- **Destinatarul** vine DOAR din fișierul de configurare local `{"destinatar": "+40…"}` (opțional `"eticheta_ecran": "<numele afișat de aplicație>"`). Fișierul stă în afara repo-ului și conține un număr real: drepturi doar pentru contul care rulează. Lipsă, formă greșită sau chei în plus = refuz (cod 2). Nu există argument pentru număr.
- **Textul** se alege din lista fixă `MESAJE` (azi un singur cod: `INTERNET_CAZUT`). Nu există text liber.
- **Porțile, toate obligatorii**:
  - Internet căzut = toate cele 3 ținte (Cloudflare, Google, Quad9, conexiune TCP pe IP, fără DNS) eșuează, în cel puțin 3 verificări consecutive (la cel mult 7 minute una de alta) și au trecut cel puțin 15 minute de la prima verificare eșuată. La pornire din 5 în 5 minute, SMS-ul pleacă la a 4-a verificare eșuată (minutul 15).
  - Niciun SMS între 22:00 și 07:00, ora României.
  - Cel mult 1 SMS la 6 ore și 3 pe zi (ziua României). Se numără **orice încercare**, inclusiv cele eșuate, ca un telefon blocat să nu deschidă aplicația la fiecare 5 minute.
  - **Un singur SMS pe incident.** Incidentul e scris în stare: se deschide la prima verificare căzută și se închide DOAR la o verificare reușită (cel puțin o țintă răspunde = internetul a revenit, dovedit). O pauză a programării, repornirea serverului sau curățarea istoricului NU îl închid. După o încercare `in_curs` / `trimis` / `necunoscut` incidentul e „anunțat” și nu mai pleacă nimic până se închide. Doar `esuat` sigur (nu s-a apăsat nimic) îl lasă neanunțat, cu reîncercare în plafoane.
  - Curățarea istoricului (încercări mai vechi de 8 zile) nu atinge incidentul deschis și păstrează rândul încercării care l-a anunțat.
- **Starea** (JSON versiunea 2, scriere atomică, lacăt): încercarea și marcajul „anunțat” al incidentului se scriu împreună, `in_curs`, ÎNAINTE de trimitere. O rulare întreruptă devine `necunoscut` și nu se retrimite. O stare coruptă (inclusiv incident nepotrivit cu ultima verificare) oprește trimiterea (cod 3) și nu e suprascrisă. Ștergerea de mână a fișierului de stare = acțiune a omului, echivalentă cu închiderea incidentului.
- **Coduri de ieșire**: `0` nimic de trimis / trimis / simulat · `2` configurare sau argumente · `3` stare coruptă · `4` SMS eșuat sigur (nu s-a apăsat nimic) · `5` rezultat necunoscut · `6` altă instanță.

### Calea de trimitere și de ce
Documentația Android (developer.android.com):
- de la Android 4.4, doar aplicația implicită de SMS scrie în furnizorul de SMS;
- `SmsManager.sendTextMessage` cere permisiunea `SEND_SMS`, pe care `adb shell` fără root și fără o aplicație instalată nu o are;
- `ACTION_SENDTO` = „Send a message to someone specified by the data”.

Rămâne deci deschiderea ecranului de compunere și apăsarea pe Trimite, pașii lui `TrimitereAdb.trimite(numar, text)`:
1. `adb get-state` = `device`.
2. `dumpsys power` arată `mWakefulness=Awake`. Ecran stins = eșec; scriptul nu trezește telefonul.
3. Ecranul curent (`uiautomator dump /dev/tty`) nu e ecranul de blocare.
4. `am start -a android.intent.action.SENDTO -d smsto:<număr> --es sms_body <text>`.
5. Ecranul de compunere se verifică înainte de orice apăsare:
   - aplicația e Google Messages (`com.google.android.apps.messaging`), singura a cărei structură a fost măsurată pe telefonul real; altă aplicație = refuz;
   - **structura măsurată (runda 4), recunoscută după `resource-id` și după ARBORE (containerul), nu după poziție**: exact un `ConversationScreenUi`; în el exact un `top_app_bar`. Sub `top_app_bar` se acceptă DOAR: butoanele cu descrierile „Înapoi”, „Apelează”, „Video”, „Mai mult” (fiecare cel mult o dată, în afara rândului de titlu), un `top_app_bar_title_row` fără text propriu, `monogram_test_tag` / `GlideMonogram` fără text, învelișuri fără id și fără text și EXACT UN nod cu text, fără id și fără descriere, în rândul de titlu = numele destinatarului. Numele trebuie să fie `eticheta_ecran` sau un număr care se normalizează la cel din configurare. Orice alt id / text / descriere în `top_app_bar`, două nume, un titlu cu al doilea destinatar, un text în afara lui dar peste banda lui = refuz;
   - nicăieri pe ecran un câmp de destinatari: `resource-id` cu `recipient` / `chip` / `contact_pick` / `to_field`, texte „Către” / „Conversație nouă” (în afara listei de mesaje), grup (`group` / `participant`) = refuz;
   - `compose_message_text` (exact unul, în afara antetului și a listei de mesaje) conține exact textul nostru; niciun alt câmp de text;
   - `Compose:Draft:Send` (exact unul, în afara antetului și a listei): fără descrierea de mesaj VOCAL (pe el sau pe un copil); cu caseta goală, același buton înregistrează un mesaj vocal, deci atunci nu se apasă;
   - textele (descrieri, nume) se compară după normalizare: fără diacritice (ș / ş, ț / ţ, ă, â, î), fără majuscule, spații unice;
   - lista de mesaje nu dovedește nimic; în plus, niciun alt număr de telefon nu apare nicăieri pe ecran;
   - butonul de trimitere e activ. Structura se schimbă doar printr-un PR, după `--proba-ecran` pe telefonul real.
   Orice abatere = „eșuat”, nu se apasă nimic.
6. **Reverificarea**: ecranul se citește încă o dată, imediat înainte de apăsare, și trece din nou prin toate verificările de la pasul 5. Se apasă doar dacă rezultatul e identic (aceeași aplicație, același antet, același câmp, același buton, aceleași bule). Alt ecran / alt destinatar / alt text = „eșuat”, nu se apasă.
7. `input tap` în centrul butonului, apoi o nouă citire a ecranului. „Trimis” doar dacă: același antet, câmpul s-a golit, a apărut exact o bulă nouă cu textul și nu apare niciun semn de eșec. Altfel „necunoscut”.

Ce rămâne neacoperit (risc acceptat, de știut): între a doua citire și apăsare trec câteva sute de milisecunde (un apel adb); un ecran schimbat exact atunci nu poate fi văzut prin adb. O conversație de grup al cărei nume e identic cu `eticheta_ecran` și care nu are niciun `resource-id` de grup ar trece; de aceea `eticheta_ecran` se folosește doar dacă aplicația nu afișează numărul.

Ce NU e documentat oficial (verificat pe paginile developer.android.com): cheia `sms_body`, comanda `input` și `uiautomator dump`. Sunt convenții folosite pe scară largă, dar trebuie probate pe telefonul real (mai jos). „Trimis” înseamnă predat aplicației de mesaje, nu livrat.

## C. `curata_media.py` (regula de ștergere, aprobată de owner 23.12.2026)

```
python -X utf8 scripts/telefon/curata_media.py                                  # PROBĂ (implicit): listează ce ar muta / șterge, nu schimbă nimic
python -X utf8 scripts/telefon/curata_media.py --aplica                         # mută în coș / șterge definitiv din coș
python -X utf8 scripts/telefon/curata_media.py --restaureaza <cale din coș>     # listează ce ar pune înapoi; cu --aplica pune înapoi
   [--confirma <amprentă>]   (doar după un refuz de plafon / ceas, cu amprenta afișată de refuz)
```

- **Rădăcini (listă fixă în cod, fără argument)**: `C:\Users\Public\paw-data\telefon_miloi` și `C:\Users\Public\paw-data\wa_descarcari`. O rădăcină lipsă e spusă în rezumat și nu e creată. Rădăcina ca legătură / junction = refuz (cod 2).
- **Termen**: poze / filme / vocale 30 de zile; documente (pdf, doc, docx, xls, xlsx, ppt, pptx, csv, txt, zip, rar, 7z, dwg, dxf, xml) și orice extensie necunoscută sau lipsă 90 de zile. Tipul vine din extensie (o poză trimisă ca document are tot 30 de zile). Vârsta = cea mai recentă dintre: data copierii din `manifest.jsonl` (dacă există rândul), mtime-ul local și data unei restaurări (din jurnal). Expirat = strict după termen, pe momentul exact.
- **Două trepte, fără ștergere directă**: (1) expirat → mutat în `<rădăcină>\.cos\AAAA-LL-ZZ\<cale relativă>` (ziua mutării, ora României), fără suprascriere; (2) după 7 zile întregi în coș (de la a 8-a zi calendaristică) → șters definitiv. Dosarele rămase goale în ziua din coș se scot.
- **Nu se ating niciodată**: fișierele aflate direct în rădăcină (`manifest.jsonl`, jurnalul, `pastreaza.txt`, starea alarmei SMS etc.), tot ce începe cu „.” (`.cos`, `.parti`, lacătele, fișiere ascunse), `*.lacat`, `*.part`, `manifest.jsonl` și `PASTREAZA.txt` oriunde.
- **De păstrat**:
  - un fișier `PASTREAZA.txt` (orice majuscule) într-un dosar = tot dosarul, cu subdosare, rămâne; în coș, un fișier al cărui dosar original are `PASTREAZA.txt` nu se șterge;
  - `<rădăcină>\pastreaza.txt` = listă de căi RELATIVE la rădăcină (fișier sau dosar; `/` sau `\`; rândurile goale și cele cu `#` sunt sărite); o cale completă, cu `..` sau un fișier ilizibil = refuz (cod 2);
  - lista de folosite `C:\Users\Gazpet-Ai\claude-tasks\telefon\folosite.txt`: câte un rând, cale completă (și cu ghilimele, ca la „Copiază ca cale”) sau SHA-256; un fișier cu acea cale (originală sau din coș) sau cu acel SHA-256 nu se mută și nu se șterge. Lista lipsă = fără protecție suplimentară (`"folosite": "lipsa"` în rezumat, plus avertisment); ilizibilă sau cu un rând care nu e nici cale completă, nici SHA-256 = refuz (cod 2).
  - Un fișier din coș marcat între timp de păstrat rămâne în coș, cu avertisment: se pune înapoi cu `--restaureaza`.
- **Legături** (symlink, junction, alt punct de reparare NTFS): nu se urmează, sunt sărite și numărate (`legaturi_sarite`). Imediat înainte de fiecare mutare și ștergere se reverifică: nicio componentă a căii nu e legătură, calea rezolvată stă sub rădăcina rezolvată, iar fișierul e același din plan (mărime, mtime, inode); altfel nu se atinge.
- **Plafon pe rulare**, pe fiecare treaptă: peste 500 de fișiere sau peste 2 GB (2.000.000.000 de octeți) = refuz (cod 3), nimic mutat sau șters, cu cifrele în rezumat. Plafonul e și pe treapta 1 (mutarea în coș), ca un ceas greșit să nu golească totul nici în coș.
- **Ceas**: refuz (cod 5) dacă ora e în urma ultimei rulări (jurnal), a ultimei copieri (manifest) sau a unei zile din coș, ori dacă a sărit cu peste 45 de zile față de ultima rulare. Doar rulările cu `--aplica` se scriu în jurnal (proba nu scrie nimic).
- **`--confirma <amprentă>`** (de confirmat de owner, vezi PR): un refuz de plafon sau de ceas afișează o amprentă calculată din motive, zi și planul exact (căi, mărimi, SHA-256). Omul verifică cifrele și ceasul, apoi rulează `--aplica --confirma <amprentă>`: trece doar dacă planul și ziua sunt identice. Fără ea, un server oprit 46 de zile sau o primă curățare cu peste 500 de fișiere ar rămâne blocate definitiv.
- **Jurnal** `<rădăcină>\curatare_jurnal.jsonl`, doar adăugare: `rulare`, `mutare`, `stergere`, `restaurare` (ora, treapta, cale, coș, mărime, SHA-256); rândul `inceput` se scrie ÎNAINTE de operație, `gata` după. Dacă jurnalul nu poate fi scris, rularea se oprește (fără jurnal nu se face nimic). Un rând tăiat (scriere întreruptă) e numărat (`jurnal_randuri_taiate`); un rând JSON străin = refuz.
- **`--restaureaza <cale>`**: un fișier sau un dosar (o zi întreagă) din `.cos`, pus înapoi la calea originală, fără suprascriere (dacă originalul există deja: eroare, ambele rămân). Fișierul restaurat primește termen nou de la restaurare.
- **O singură instanță**: lacăt `<rădăcină>\.curata_media.lacat` + lacătul copierii (`.copiaza_media.lacat`) unde există copierea; ocupat = cod 6 (și copierea pornită în timpul curățării se oprește cu codul ei 6, se reia la rularea următoare).
- **Erori pe fișier** (blocat, drepturi, coliziune în coș): numărate, restul continuă, cod 4.
- **Rezumatul JSON** (ultimul rând, `{"rezumat": …}`), pentru raportul de vineri: `treapta1` (mutate în coș) și `treapta2` (șterse definitiv) cu `fisiere`, `octeti`, `efectuate`, `erori`; `pe_tip` (poze / filme / vocale / documente × treaptă); `cos_in_asteptare`; `protejate` (`dosar_pastreaza`, `lista_pastreaza`, `folosite`); `in_termen`, `legaturi_sarite`, `ascunse_sarite`, `schimbate`, `erori`, `radacini`, `folosite`, `refuz` (motive + amprentă), `confirmat`, `proba`.
- **Copierea nu reface ce s-a șters**: `copiaza_media.py` decide după `manifest.jsonl` (identitatea de pe telefon și SHA-256), nu după fișierele locale; testul `TestNuSeRecopiaza` o arată și cu reverificarea prin SHA-256 pornită.
- **Coduri de ieșire**: `0` ok · `2` argumente / configurare / listă ilizibilă / rădăcină legătură · `3` refuz de plafon · `4` eroare parțială · `5` refuz de ceas · `6` altă instanță.

## Oprire
- Toate scripturile fac o singură trecere și se opresc singure. Oprirea definitivă = dezactivarea sarcinii programate (dacă omul a creat-o).
- Alarma: fără `--activ` nu atinge telefonul. Ștergerea fișierului de configurare o oprește complet (refuz, cod 2).
- Un proces agățat se poate opri oricând: lacătul se eliberează singur, iar o încercare SMS întreruptă rămâne „necunoscut” (nu se retrimite).

## De probat de om pe telefonul real (înainte de orice programare)
1. `adb devices` arată telefonul `device` (depanarea USB autorizată pentru server).
2. `copiaza_media.py --de-la <azi> --proba` listează fișierele așteptate (verifică că `adb shell` poate citi `Android/media` pe versiunea telefonului). Apoi o rulare reală cu `--limita-mb 20` și verificarea câtorva fișiere (se deschid, au calitatea originală). În `manifest.jsonl`: `mtime_ns` nu e `null`, iar `ctime` și `inode` sunt nenule și diferite între fișiere (altfel identitatea e incompletă și totul se reverifică prin SHA-256 la fiecare rulare). Și: nume grele (apostrof, spații, diacritice, emoji) copiate corect; nicio scriere pe telefon.
3. Telefonul: „Rămâi activ” (Stay awake) la încărcare, fără blocare cu PIN pe durata probei, aplicația implicită de mesaje stabilită (altfel apare alegerea de aplicație → eșec sigur). Recomandat: mesaje prin chat/RCS dezactivate, ca SMS-ul să nu aștepte internet.
4. `alarma_sms.py --proba-ecran --activ`: trebuie să dea `proba_ecran: true`. Dacă dă un refuz de structură (`ecran_neconversatie`, `antet_lipsa`, `antet_nod_necunoscut`), ieșirea are `id_uri_ecran` (doar identificatorii elementelor, fără texte): o actualizare a aplicației de mesaje se tratează printr-un PR pe structura din cod (nu se ocolește verificarea). Dacă numărul e salvat în agendă, aplicația afișează numele: pune exact acel nume în `eticheta_ecran`. Se probează și cu o conversație de grup deschisă înainte (trebuie refuz). După probă, ciorna se șterge de mână.
5. O trimitere reală, doar cu acordul owner-ului, către destinatarul din configurare: cablul de rețea scos ≥ 20 de minute, ziua, cu `--activ` pornit la 5 minute. Se verifică pe telefonul destinatarului că a sosit un singur SMS, că starea arată `trimis`, că după încă 6 ore fără internet NU pleacă al doilea și că, după revenirea internetului, incidentul e închis (`"incident": null`). Tot atunci: întreruperea procesului în jurul apăsării → starea `necunoscut`, fără retrimitere; limitele 22:00 / 07:00 și plafonul pe zi.

## Teste
```
python -X utf8 -m unittest discover -s scripts/telefon -p "test_*.py" -v
python -X utf8 scripts/telefon/mutanti_telefon.py      # cod 0 = martorii trec și toți mutanții sunt prinși (A, B și C = curățarea)
```
Testele curățării lucrează doar pe dosare temporare: rădăcinile și lista de folosite se dau prin parametrii funcției `ruleaza`, ceasul e fix.
