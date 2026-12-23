# Telefonul Miloi (Android, prin adb): copierea media WhatsApp + SMS de rezervă

Două scripturi Python 3.13, doar biblioteca standard. Nu instalează nimic și nu programează nimic: pornirea periodică (Task Scheduler) o hotărăște și o face omul, separat.
Testele folosesc un **adb fals** (`adb_fals.py`): nu ating telefonul și nu pornesc `adb.exe`.

| Fișier | Rol |
|---|---|
| `copiaza_media.py` | copiază pe server fișierele primite pe WhatsApp (calitatea originală), **doar citire** pe telefon |
| `alarma_sms.py` | trimite un SMS de rezervă unui singur destinatar când serverul nu are internet |
| `telefon_comun.py` | apelul adb cu timeout și listă albă, citarea pentru shell-ul telefonului, lacătul, scrierea atomică; ora României vine din `scripts/wa/wa_jurnal.py` (același ajutător, nemodificat) |
| `adb_fals.py` | telefonul simulat pentru teste (JSON + jurnal al apelurilor) |
| `test_copiaza_media.py`, `test_alarma_sms.py` | testele unittest |
| `mutanti_telefon.py` | strică pe rând fiecare poartă (pe o copie) și verifică că testele pică |

Adb-ul real se dă cu `--adb <cale către adb.exe>` sau prin variabila `TELEFON_ADB` (implicit `adb` din PATH); `--serial <id>` când sunt mai multe telefoane.

## A. `copiaza_media.py`

```
python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01 --proba      # doar listează ce ar copia, nu scrie nimic
python -X utf8 scripts/telefon/copiaza_media.py --de-la 2026-12-01              # prima rulare: --de-la e obligatoriu
python -X utf8 scripts/telefon/copiaza_media.py                                 # rulările următoare: ține minte --de-la din manifest
   [--dest <dosar>] [--limita-mb 500] [--timeout-adb 120] [--leaga <arhiva.jsonl>]
```

- **Surse (listă fixă)** sub `/sdcard/Android/media/com.whatsapp/WhatsApp/Media`: `WhatsApp Documents`, `WhatsApp Images`, `WhatsApp Video`, `WhatsApp Voice Notes` (cu subdosare). Se sar `Sent`, `Private` și tot ce e ascuns (nume care încep cu „.”).
- **Destinație**: `<dest>\AAAA-LL-ZZ\<documente|imagini|video|vocale>\<nume>` (ziua = data modificării pe telefon, ora României). Implicit `C:\Users\Public\paw-data\telefon_miloi`.
- **Doar citire pe telefon**: orice apel adb trece printr-o poartă care acceptă exact `get-state`, `pull` din dosarul Media și trei forme de comandă (`find … -print0`, `stat -c '%s %Y' -- …`, `sha256sum -- …`). `push`, `rm`, `mv`, `input`, `am`, `find -delete` etc. sunt refuzate înainte să pornească vreun proces.
- **Numele de fișiere sunt conținut extern**: în shell-ul telefonului ajung doar citate între apostrofuri. Local primesc un nume Windows sigur (caractere interzise → `_`, nume rezervate `CON`/`NUL`/`COM1`… → prefix `_`, fără punct/spațiu final, cale ≤ 259 caractere cu extensia păstrată). La coliziune se adaugă `_<primele 8 din SHA-256>`.
- **Copierea**: SHA-256 pe telefon → `pull` într-un `.part` → mărime + SHA-256 local = telefon → `stat` din nou pe telefon (nemodificat) → redenumire atomică fără suprascriere → rând în `manifest.jsonl`. Un fișier care se schimbă pe parcurs nu intră în manifest și se reia la rularea următoare.
- **Manifest** `<dest>\manifest.jsonl`, doar adăugare: `sursa, tip, marime, mtime, sha256, cale_locala, copiat_la, conversatie, legare`. Un fișier cu aceeași sursă + mărime + mtime e sărit.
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
  - Un rezultat „necunoscut” oprește orice retrimitere până revine internetul.
- **Starea** (JSON, scriere atomică, lacăt): încercarea se scrie `in_curs` ÎNAINTE de trimitere. O rulare întreruptă devine `necunoscut` și nu se retrimite. O stare coruptă oprește trimiterea (cod 3) și nu e suprascrisă.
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
   - aplicația e una de mesaje cunoscută;
   - câmpul de text conține exact textul nostru;
   - destinatarul apare pe ecran (numărul, sau `eticheta_ecran`), iar niciun alt număr nu e afișat;
   - există un singur buton Trimite, activ.
   Orice abatere = „eșuat”, nu se apasă nimic.
6. `input tap` în centrul butonului, apoi o nouă citire a ecranului. „Trimis” doar dacă: câmpul s-a golit, a apărut exact o bulă nouă cu textul și nu apare niciun semn de eșec. Altfel „necunoscut”.

Ce NU e documentat oficial (verificat pe paginile developer.android.com): cheia `sms_body`, comanda `input` și `uiautomator dump`. Sunt convenții folosite pe scară largă, dar trebuie probate pe telefonul real (mai jos). „Trimis” înseamnă predat aplicației de mesaje, nu livrat.

## Oprire
- Ambele scripturi fac o singură trecere și se opresc singure. Oprirea definitivă = dezactivarea sarcinii programate (dacă omul a creat-o).
- Alarma: fără `--activ` nu atinge telefonul. Ștergerea fișierului de configurare o oprește complet (refuz, cod 2).
- Un proces agățat se poate opri oricând: lacătul se eliberează singur, iar o încercare SMS întreruptă rămâne „necunoscut” (nu se retrimite).

## De probat de om pe telefonul real (înainte de orice programare)
1. `adb devices` arată telefonul `device` (depanarea USB autorizată pentru server).
2. `copiaza_media.py --de-la <azi> --proba` listează fișierele așteptate (verifică că `adb shell` poate citi `Android/media` pe versiunea telefonului). Apoi o rulare reală cu `--limita-mb 20` și verificarea câtorva fișiere (se deschid, au calitatea originală).
3. Telefonul: „Rămâi activ” (Stay awake) la încărcare, fără blocare cu PIN pe durata probei, aplicația implicită de mesaje stabilită (altfel apare alegerea de aplicație → eșec sigur). Recomandat: mesaje prin chat/RCS dezactivate, ca SMS-ul să nu aștepte internet.
4. `alarma_sms.py --proba-ecran --activ`: trebuie să dea `proba_ecran: true`. Dacă numărul e salvat în agendă, aplicația afișează numele: pune exact acel nume în `eticheta_ecran`. După probă, ciorna se șterge de mână.
5. O trimitere reală, doar cu acordul owner-ului, către destinatarul din configurare: cablul de rețea scos ≥ 20 de minute, ziua, cu `--activ` pornit la 5 minute. Se verifică pe telefonul destinatarului că a sosit un singur SMS și că starea arată `trimis`.

## Teste
```
python -X utf8 -m unittest discover -s scripts/telefon -p "test_*.py" -v
python -X utf8 scripts/telefon/mutanti_telefon.py      # cod 0 = martorii trec și toți mutanții sunt prinși
```
