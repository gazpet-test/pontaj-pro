# scripts/wa — jurnalul WhatsApp în BD și colectorul (migrarea 20270209a)

Specificația: `docs/wa/CONTINUITATE_WHATSAPP.md`. Scripturile WhatsApp propriu-zise (trimitere, citire, descărcare) stau **în afara repo-ului**, pe server;
aici e doar ce pot chema ele ca să scrie / citească starea în BD, plus colectorul independent de Claude. Nimic de aici nu trimite mesaje.

## Fișiere
- `wa_jurnal.py` — modulul de jurnalizare: ajutătoare pure (aceeași regulă ca funcțiile SQL `public.wa_*`: numărul canonic, textul canonic + sha256, noaptea
  22–07 Europe/Bucharest fără tzdata), apelurile funcțiilor de server `wa.srv_*`, stratul de conexiune, **cheia durabilă a intenției** (`cheie_intentie`),
  **protocolul trimiterii** (`trimite_protocol`) și un CLI mic pentru scripturile shell / vechi.
- `wa_colector.py` — colectorul: la fiecare trecere mătură lacătele expirate în `expediere` (devin `incert`), ia lista albă (`wa.srv_lista_alba`), deschide fiecare
  conversație (căutând numărul în bara laterală, fără reîncărcarea paginii; verifică titlul antetului: eticheta exactă sau numărul canonic COMPLET), citește ultimele N mesaje (fereastră suprapusă), le scrie
  într-un lot (deduplicare în BD), apoi — DOAR după persistare — salvează reperul (`wa.srv_colectare_stare`) și verifică răspunsul.
- `wa_extrage_rand.js` — extractorul rulat în browser pe toate rândurile conversației (un obiect pe rând, eroarea unui rând = `{eroare}`; textul fidel, pe părți;
  semnalele direcției; scheletele virtualizate). Forma DOM-ului pe care se bazează: `docs/wa/CONTINUITATE_WHATSAPP.md` §3.1.
- `wa_lista_propunere.py` — propunerea listei de urmărire (runda 3): conversațiile INDIVIDUALE deschise pe contul asistentului → CSV de previzualizare
  (doar citire, fără BD; inserarea în `wa_contacte` / `wa_fire` o face coordonatorul). Vezi secțiunea de mai jos.
- `wa_intervale.json` — intervalele colectorului (20270216a; O SINGURĂ definiție): task-ul la `grupuri_min` (10), persoanele la `persoane_min` (25), toleranța (60 s: pragul efectiv al persoanelor = 24 min; cu task-ul la 10 min, o persoană e citită la ~30 min).
- `wa_urmarire_erp.py` — urmărirea coordonatoarei citită din ERP, fără browser (20270216a; înlocuiește `poll_fire_v2.sh`, același contract de ieșire);
  `wa_urmarire_fire.exemplu.json` = forma configurării (fișierul real stă în afara repo-ului). Secțiunea „Grupurile și urmărirea din ERP” de mai jos.
- `test_wa_jurnal.py`, `test_wa_colector.py`, `test_wa_lista_propunere.py`, `test_wa_grupuri.py`, `test_wa_urmarire_erp.py` — fără BD, fără WhatsApp:
  `python -m unittest discover -s scripts/wa -p "test_*.py"`.
- `test_wa_extrage_rand.mjs` — extractorul pe un DOM SINTETIC după forma reală (jsdom) + clasificarea Python cap-coadă: `REDARI_JSDOM_DIR=<jsdom> node scripts/wa/test_wa_extrage_rand.mjs`.
- `test_wa_marcaj_grup.mjs` — marcajul de grup din „Info grup” („Grup · Membri: 19”): aceeași regulă în Python și în browser, pe tabelul comun
  `wa_marcaj_grup_cazuri.json` (rulat și de `test_wa_grupuri.py`) + comparație directă cu Python pe intrări generate; Node simplu, fără jsdom:
  `node scripts/wa/test_wa_marcaj_grup.mjs` (vitest îl pornește prin `wa_marcaj_grup.test.mjs`). Marcajul se verifică DOAR pe textul BRUT al frunzei
  (`textContent`, fără Cf scos / trim înainte; extractorul îl trimite în `panou_grup_brut`); titlul se compară tot pe textul BRUT al frunzelor
  (`panou_grup`, null peste 120 de puncte de cod), cu `titlu_comparabil` / `_JS_TITLU_COMPARABIL` (tabelul comun `wa_titlu_cazuri.json`); tabelul
  rulează și prin traseul real: `_JS_ADUCE` / `_JS_EXTINDE` întregi aici, extractor → Python în `test_wa_extrage_rand.mjs`.
- `mutanti_wa_colector.py` — mutanții legării (antet, număr, cheie, direcție, schelete, ore deduse, citire, extindere), ai extractorului, ai apăsării și ai
  propunerii listei, pe o copie temporară:
  `python -X utf8 scripts/wa/mutanti_wa_colector.py --jsdom <jsdom>` (cod 0 = toți prinși).
- `scripts/pglite/test_wa_jurnal_sql.mjs` — execută în PGlite SQL-ul pe care modulul îl dă lui psql (valori grele, 1 MB, lot de 500, injecție, NUL).
- `wa_arhiva_grupuri.py` — arhiva zilnică a grupurilor observate (22.12.2026, înlocuiește `claude-tasks\wa\arhiva_grupuri.sh`): un fișier text pe grup și pe
  zi în `paw-data\wa_observatii` (citit de sinteza săptămânală), fără BD. Secțiunea „Arhiva grupurilor” de mai jos. Teste: `test_wa_arhiva_grupuri.py`;
  mutanți: `python -X utf8 scripts/wa/mutanti_wa_arhiva_grupuri.py` (cod 0 = toți prinși).
- `scripts/server/wa_colector_lansator.py` — lansatorul pornirii automate (W3, secțiunea de mai jos); `scripts/server/test_wa_colector_lansator.py` (logica pură +
  integrarea reală pe serverul Windows, cu o clonă git temporară și un colector fals) și `scripts/server/mutanti_wa_colector_lansator.py` (cod 0 = toți prinși).

## Conexiunea (fără secrete în repo)
- `WA_DB_DSN` = `postgresql://wa_colector@<host>:<port>/postgres` — DOAR forma URI, **fără parolă** în nicio formă; parametri permiși: `sslmode`,
  `connect_timeout`, `application_name`. Modulul refuză forma cuvânt=valoare, `user:parola@`, `?password=` (și codat `%xx`), alți parametri, mai multe host-uri.
  Parola stă în `pgpass` (`PGPASSFILE` sau locația implicită libpq), pusă de coordonator după `ALTER ROLE wa_colector PASSWORD '…'`.
- Driverul: `psycopg` (v3) sau `psycopg2` dacă sunt instalate în interpretorul folosit (parametri); altfel `psql` din PATH (sau `WA_PSQL=<cale>`): SQL-ul
  static pe **stdin** (`-f -`), fiecare valoare ca literal base64 decodat în BD — nicio valoare în linia de comandă, nimic de interpolat. Rolul `wa_colector`
  n-are drepturi pe tabele: doar `EXECUTE` pe `wa.srv_*`.
- Browserul (doar colectorul): `WA_CDP_OWNER` / `WA_CDP_ASISTENT` = portul CDP (loopback) al Edge-ului fiecărui cont. Fără valori implicite: un cont fără port e
  sărit și semnalat (`FARA_CITITOR`).
- Exclusivitatea tab-ului — **OBLIGATORIE**: `WA_LACAT_TAB_DIR` = dosar local; fără el colectorul refuză să pornească (cod 2). `wa_jurnal.LacatTab`
  (`with J.LacatTab.din_mediu("asistent", "wa_send"): …`) creează exclusiv `wa_tab_<cont>.lock`; colectorul îl ține pe toată trecerea și sare contul dacă e
  ocupat (`TAB_OCUPAT`); un lacăt rămas de la un proces mort NU se sparge automat. TOATE uneltele care folosesc același tab (trimitere, citire, descărcare)
  trebuie să-l ia — integrarea în scripturile de pe server (în afara repo-ului) e pasul coordonatorului ÎNAINTE de pornirea colectorului. În plus, fiecare
  instantaneu capturează ATOMIC titlul antetului și rândurile (un singur apel JS). Id-ul mesajului din DOM NU mai conține conversația (de la 08.12.2026
  `data-id` = doar id-ul hex), iar două contacte pot avea același nume salvat: deschiderea prin căutarea numărului în bara laterală, fără reîncărcarea paginii
  (rezultatul unic din „Conversaţii”; rezervă: navigarea după număr o singură dată; `docs/wa/CONTINUITATE_WHATSAPP.md` §3.x) + titlul = eticheta exactă sau numărul, apoi „Detalii contact”
  se deschide MEREU (și pentru titlurile numerice: un nume salvat poate arăta ca numărul altcuiva) și RĂMÂNE DESCHIS pe toată citirea, iar fiecare instantaneu capturează titlul + numărul din panou +
  rândurile în același apel. Instantaneul e al contactului doar cu titlul confirmat ȘI numărul dovedit în aceeași captură; altfel (și cu zero rânduri), ca și
  la un rând cu alt expeditor („<nume>:” ≠ „Tu:” / titlul), citirea e anulată (nimic scris). Panoul se închide la final: doar butonul „Închide” / „Close” din containerul panoului (exact unul), apoi se verifică
  dispariția; panou deja dispărut = nimic apăsat.
- Registrul intențiilor (doar trimiterea): `WA_REGISTRU_INTENTII` = un dosar LOCAL pe server, în afara repo-ului (ex. `C:\Users\Public\paw-data\wa_intentii`).

## Protocolul trimiterii (ce adaugă scriptul de trimitere existent)
Varianta recomandată = în Python, prin funcția testată `wa_jurnal.trimite_protocol(baza, cheie, cont, contact, fir, text, executor, ciorna, apasa_enter,
confirmare)`: scriptul de trimitere dă doar cele trei funcții de browser (ciorna fără Enter / Enter / confirmarea), modulul face tot restul și se OPREȘTE
înainte de Enter la orice refuz, eroare de BD, timeout sau răspuns invalid.

Varianta CLI (shell): fiecare pas trebuie să iasă cu **cod 0** (= răspuns `{"ok": true}`); orice alt cod OPREȘTE trimiterea înainte de Enter.
Coduri: `0` = ok; `1` = BD a refuzat (`{"ok": false, "cod": …}`: oprire); `2` = argumente greșite; `3` = BD / conexiune / răspuns invalid (necunoscut: oprire,
nu se reîncearcă orbește).
```
set -e   # orice cod ≠ 0 oprește scriptul
CHEIE=$(python -I -X utf8 wa_jurnal.py cheie-intentie --registru "$WA_REGISTRU_INTENTII" --intentie "<id stabil al intenției, ex. anunt-2026-12-07-contact-3>" | jq -er .cheie)
   # aceeași intenție → aceeași cheie, și după restart (fișierul e publicat atomic ÎNAINTE de orice); NU folosi cheie-noua pentru o intenție care se poate relua
python -I -X utf8 wa_jurnal.py pune --cheie "$CHEIE" --cont asistent --contact <id> --fir <id> --text-file msg.txt          # 0 = în coadă (sau existentă)
P=$(python -I -X utf8 wa_jurnal.py preia --cheie "$CHEIE" --executor "<nume proces>")                                          # 0 = lacăt luat
GEN=$(echo "$P" | jq -er .generatie)                                                                                            # textul canonic: .text
  … dry-run în browser cu textul primit (verifică antetul; NU apasă Enter) …
python -I -X utf8 wa_jurnal.py marcheaza --cheie "$CHEIE" --generatie "$GEN" --stare dry_run_ok --rezultat "DRY_RUN_OK"
python -I -X utf8 wa_jurnal.py marcheaza --cheie "$CHEIE" --generatie "$GEN" --stare expediere      ← cod 0 OBLIGATORIU, IMEDIAT înainte de Enter
set +e   # de aici NIMIC nu se reîncearcă
  … Enter (O SINGURĂ DATĂ; o excepție aici = incert) …
python -I -X utf8 wa_jurnal.py marcheaza --cheie "$CHEIE" --generatie "$GEN" --stare sent --rezultat "SENT_OK" [--ora <iso>] [--cheie-sursa <data-id>]
     sau --stare failed (semnul roșu: ABORT_SEND_FAILED)  sau --stare incert (fără bifă, timeout, excepție, cod necunoscut)
     dacă marcarea finală pică: NU se reapasă nimic; BD rămâne în `expediere`, lacătul expiră → `incert` (măturarea colectorului) → owner-ul verifică
```
Clasificarea codurilor scriptului: `wa_jurnal.clasifica_rezultat_trimitere(cod, dupa_enter)` — după Enter, doar `SENT_OK` și `ABORT_SEND_FAILED` (token exact)
sunt certe; orice altceva (inclusiv coduri asemănătoare necunoscute) e **incert** (nu se retrimite; owner-ul rezolvă din ecran). `GENERATIE_VECHE` = lacătul a
fost repreluat de alt executor: executorul vechi se oprește complet (nu mai marchează, nu apasă nimic). Contul din scripturile vechi (`WA_CONT=razvan|milmoi`) se
traduce cu `wa_jurnal.cont_din_wa_cont` (owner / asistent).

## Colectorul pe server
```
python -I -X utf8 scripts/wa/wa_colector.py --o-data [--n 40] [--doar-cont asistent]     # o trecere (pe server: lansatorul W3, la 30 de minute)
python -I -X utf8 scripts/wa/wa_colector.py --interval 300                                 # buclă
```
Ieșirea: o linie JSON pe conversație (numărători, coduri; **niciodată textul mesajelor**) și un rezumat al trecerii. Codul procesului (`--o-data`, pentru
Task Scheduler): `0` = lista albă citită și toate conversațiile ok ȘI complete; `4` = toate ok, dar cel puțin o citire neconcludentă (zero rânduri, rânduri
nerecunoscute, limita derulării, începutul neconfirmat …); `1` = cel puțin o conversație eșuată sau un gol nesemnalat; `2` = configurare (inclusiv lacătul
lipsă); `3` = BD / lista albă ilizibilă (NU „zero conversații”); `5` = trecerea s-a oprit la lucrul manual (`WA_MANUAL_FISIER`: `.wa_manual` proaspăt,
cu ora în viitor sau ilizibil; conversațiile rămase marcate `amanat`, nimic scris pe ele). Reperul se mută DOAR pe o citire curată (nimic nepersistabil, fără conflicte /
discontinuitate / limită / recitire eșuată); altfel rămâne, iar golul se detectează față de el la trecerile următoare. Rândurile citite dar nepersistate
(nerecunoscut / fără oră / cheie invalidă / eroare DOM / conflict) se SEMNALEAZĂ durabil în BD ca lipsă (`gol_semnalat_la` + nota `LIPSA_SEMNALATA`) chiar
la prima colectare, ca o trecere curată ulterioară să nu le ascundă. Aceeași cheie cu conținut integral diferit (amprentă înainte de trunchiere) = conflict;
semnalele de trunchiere / text compus se cumulează pe cheie. Cheia sursei = id-ul mesajului (hex 16..64, egal cu `data-testid` `conv-msg-<id>`); vechea formă
`true_/false_<JID>_<id>` e refuzată (`cheie_invalida`: două forme ale aceluiași mesaj ar da două chei). Direcția = cel puțin DOUĂ semnale concordante, niciunul
contrar (eticheta „Tu:” / „<titlu>:”, expeditorul din `data-pre-plain-text`, bifele din `msg-meta` — doar la trimise —, coada, așezarea bulei = alinierea
calculată a containerului și / sau poziția față de centru, ca UN semnal); altfel
`directie_incerta` (nepersistat, semnalat). Rândurile din afara ecranului sunt SCHELETE (id fără conținut): conținutul vine din instantaneul în care sunt
randate (`neincarcat` = aparițiile scheletelor pe instantanee, NU lipsă; `schelete_rezolvate` = cheile rezolvate astfel); după derulare, scheletele rămase
sunt aduse în ecran pe rând (pasul de completare: cel mult 12, câte 4 capturi verificate fiecare, doar derulare); o cheie niciodată încărcată = `nerezolvate`
(lipsă). Documentele / media fără text n-au `data-pre-plain-text`: ora vine din msg-meta („HH:MM”), iar ziua dintr-un INTERVAL: separatoarele de zi prezente
(„Azi” / „Ieri” / ziua săptămânii / dată, față de ziua citirii verificată; jos = cel de dinainte, sus = cel de după minus o zi; `ore_din_separator`) intersectat cu
zilele dintre marginile vecine (orele sigure ale rândurilor confirmate — și restrânse / cu direcție incertă; în ora dublată, ambele momente — sau momentul
citirii, la capăt); momentul trebuie să fie unic și între margini — altfel `ore_nededuse` (lipsă). Separatoare contrazise (rând datat în afara intervalului,
interval gol, ordine necrescătoare) = TOATE ignorate (`separatoare_contrazise`). Browserul trebuie să fie în fusul `Europe/Bucharest` (altfel `ABORT_FUS_BROWSER`). Un mesaj lung restrâns („Afişează mai mult”)
are textul incomplet în DOM (`restrans` = aparițiile): după derulare și completare, cititorul îl aduce în ecran și apasă DOAR butonul lui (`_JS_EXTINDE`: unic
în elementul cu `data-id`, în `msg-container`, `role=button`, fără link / text / câmp editabil deasupra, etichetă cunoscută; titlul și numărul verificate în
același apel), recitește (cel mult 5 capturi), apoi verifică adresa / dialogurile / meniurile (schimbate = `ABORT_EXTINDERE_EFECT`, nimic scris); cel mult 10
mesaje pe citire, fiecare o dată; o captură contează ca extindere doar dacă butonul a dispărut ȘI textul e mai lung decât cel restrâns. Textul întreg se
persistă doar dacă FIECARE apariție restrânsă îl continuă (aceeași `data-pre-plain-text`, textul fără „…” final = prefixul, textul întreg diferit și strict
mai lung decât cel restrâns cu „…” cu tot) și încape în limita contractului (20.000): `extinse_ok`; altfel cheia rămâne lipsă semnalată (`extinse_esuat`, din
care `extinse_nepotrivite` / `extinse_prea_lungi` — nimic trunchiat salvat). Aceeași cheie cu două conținuturi întregi diferite (`conflicte`) nu se
persistă deloc (nicio versiune). Apăsările
(`incercate` / `negasite` / `refuzate` / `apasate` / `extinse`) apar în linia JSON a conversației (`apasari`). Pe fiecare conversație: `ok` = mesajele persistate și progresul confirmat de BD (`progres`: `SALVAT` /
`REPER_VECHI` = alt colector a mers mai departe / `NESALVAT: …`); `complet` = nimic nepersistabil / trunchiat / compus, citire continuă, reperul anterior găsit;
numărătorile pe categorii (`persistabile`, `nemesaj` = rând de sistem recunoscut POZITIV — dată, criptare, „mesaje necitite” —, `nerecunoscut`, `fara_ora`,
`cheie_invalida`, `straina`, `restrans`, `eroare_dom`, plus `trunchiate`, `compuse`, `conflicte`, `discontinuu`, `extinse_*`) au suma = rândurile inspectate pe toate instantaneele;
un mesaj cu id + oră dar fără text / media extras e `nerecunoscut`. Zero rânduri NU confirmă o conversație goală (`ZERO_RANDURI`). Derularea: fiecare
instantaneu e clasificat separat, cheile tuturor se îmbină COMPLET (nimic de după ancoră nu se pierde), aceeași cheie cu alt conținut = conflict, un
instantaneu fără cheie comună = discontinuu; derularea mută panoul cu ~80% din înălțime (progres = poziția SAU chei noi; sus de tot se așteaptă
mesajele mai vechi); oprirea fără `n` mesaje încărcate e completă doar cu începutul conversației confirmat (anunțul de criptare, rând de sistem), altfel
`INCEPUT_NECONFIRMAT`; limita de pași = `LIMITA_DERULARE`; panou nederulabil = `DERULARE_IMPOSIBILA`. Recitirea pentru gol se adaugă la prima citire. O eroare de citire / recitire nu oprește trecerea și nu mută reperul; `gol_nesemnalat` = golul n-a putut fi scris în BD. Pornirea pe server, parola rolului și programarea sunt pașii coordonatorului, după aplicarea migrării. Efect secundar cunoscut: deschiderea
conversației marchează mesajele ca citite în WhatsApp. Selectoarele DOM au fost sondate (doar citire) și cititorul a fost rulat FĂRĂ BD pe conversația de
probă la 08.12.2026 (forma: `docs/wa/CONTINUITATE_WHATSAPP.md` §3.1); WhatsApp Web își schimbă DOM-ul fără anunț, deci orice formă nouă iese pe categoriile
de refuz (cheie invalidă, nerecunoscut, direcție incertă …), nu ca mesaje greșite. Prima trecere cu BD se face cu `--o-data` pe conversația de probă, cu
ieșirea verificată de om.

Formele recunoscute după prima trecere pe 15 conversații (runda 4, 09.12.2026; detaliile în `docs/wa/CONTINUITATE_WHATSAPP.md` §3.1):
- **cont de afaceri**: numărul din cardul „despre și număr” al panoului (`container_with_separator` > `selectable-text`), fără listele de grupuri comune;
  regula nu se relaxează — TOATE numerele din panou = numărul cerut, cel puțin unul;
- **mesaj șters** („Ai şters acest mesaj” / „Acest mesaj a fost şters” + iconița `ic-block`) = `nemesaj` (numărat `sterse`); un reper șters nu dă gol fals;
  aceeași cheie cu conținut într-o captură și ștearsă în alta = conflict (nimic salvat);
- **afișare unică** primită (textul fix + iconița `wds-ic-view-once`) = mesaj cu `tip = altul`, fără text (numărat `afisare_unica`);
- **doar emoji**: textul din `DIV[data-testid=selectable-text]`, folosit doar când rândul n-are `span.selectable-text` și nicio media;
- **notificarea mesajelor temporare** (mesaj de sistem) = `nemesaj`.
Toate cer recunoaștere POZITIVĂ (iconița ȘI textul exact); orice altă formă rămâne `nerecunoscut` (lipsă semnalată).

## Pornirea automată (W3, decizia owner-ului 09.12.2026)
Lansatorul `scripts/server/wa_colector_lansator.py` (rulat de Task Scheduler la 30 de minute) pornește colectorul DOAR pe contul asistentului
(`--o-data --n 40 --doar-cont asistent`), zilnic între 07:00 și 22:00 ora României. La fiecare pornire, în ordine: `OPRIT` în dosar → nu pornește nimic;
în afara ferestrei → iese; lucru manual (`C:\Users\Gazpet-Ai\claude-tasks\wa\.wa_manual` mai nou de 15 minute, cu ora în viitor sau ilizibil) → amânat; o trecere
anterioară încă în lucru (lacăt pe `lansator.lock`) → iese; Job Object („kill on job close”) înaintea oricărui proces copil; perimetrul (ACL pe SID-uri,
fără legături / junction) și codul (`cod\scripts\wa\` identic byte cu byte cu commit-ul din `origin/main`, fără fișiere sau dosare în plus — și fără
`__pycache__`) ca la `grafic_worker_lansator.py`; lacătul tab-ului (`C:\Users\Public\paw-data\wa_lacat\wa_tab_asistent.lock`) sau altă unealtă WhatsApp în
lucru (python cu `wa_citeste` / `wa_send` / `wa_descarca` / `wa_colector` / `wa_lista_propunere` în linia de comandă; enumerarea eșuată — cod ≠ 0, ceva pe
stderr, ieșire neașteptată — = amânat) → amânat. IMEDIAT înainte de pornire se reverifică `OPRIT`, fereastra, `.wa_manual` și lacătul tab-ului (pot apărea în
timpul verificărilor lungi). Colectorul primește `WA_MANUAL_FISIER` și verifică lucrul manual înaintea FIECĂREI conversații: dacă a început, conversația
curentă și cele rămase nu se ating (`AMANAT_MANUAL`, codul de ieșire 5), se reiau la trecerea următoare.
Colectorul rulează cu mediul construit de la zero (`WA_DB_DSN` fără parolă, `WA_PSQL`, `WA_CDP_ASISTENT=9334`, `WA_LACAT_TAB_DIR`; fără `WA_CDP_OWNER`,
`PYTHON*`, `NODE_OPTIONS`, `PG*`) și cu limita de 25 de minute: la depășire, lansatorul oprește tot ce rulează în job (colectorul și driverul Playwright),
recitește jobul și eliberează lacătul tab-ului DOAR dacă jobul e gol și lacătul arată pid-ul copilului și unealta `wa_colector` (la fel după o cădere a
colectorului care a lăsat lacătul în urmă); un lacăt al altui proces nu se atinge. Verificarea și ștergerea se fac pe UN handle deschis exclusiv (nimeni nu
poate înlocui fișierul între ele; un lacăt ținut deschis de altcineva rămâne). Jurnalul lunar `jurnal\wa_colector_AAAALL.log` (ultimele 3 luni) are
DOAR numărători, booleene și coduri: fiecare linie a colectorului trece printr-o listă albă; textele (erori, nume, mesaje) nu ajung pe disc.

Instalarea (după merge și „da”-ul owner-ului; o face owner-ul / coordonatorul, nu o sesiune de cod):
1. Dosarul `C:\ProgramData\Gazpet\wa-colector\`, creat de owner **ca administrator**, cu ACL fără moștenire — doar contul serverului, SYSTEM,
   Administrators — și proprietarul Administrators (lansatorul refuză orice alt SID cu drept de scriere, inclusiv OWNER RIGHTS):
   `icacls C:\ProgramData\Gazpet\wa-colector /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F <contul serverului>:(OI)(CI)F`
   și `icacls C:\ProgramData\Gazpet\wa-colector /setowner *S-1-5-32-544`.
2. `cod\` = clonă git făcută cu `-c core.autocrlf=false` (blob-urile identice byte cu byte), pe commit-ul din main:
   `git clone -c core.autocrlf=false https://github.com/gazpet-test/pontaj-pro C:\ProgramData\Gazpet\wa-colector\cod`, apoi
   `git -C …\cod checkout --detach origin/main`. Actualizarea = pas deliberat (`fetch` + `checkout --detach origin/main`). Nimic nu se rulează din `cod`
   (un `__pycache__` apărut acolo oprește lansatorul).
3. `lansator.py` = copia byte cu byte din main: `copy /b …\cod\scripts\server\wa_colector_lansator.py C:\ProgramData\Gazpet\wa-colector\lansator.py`
   (din clona cu `autocrlf=false`; NU din copia de lucru a unei sesiuni, unde fișierele pot avea CRLF — `task_nou.sh` refuză altfel).
4. Parola rolului `wa_colector` în `pgpass`-ul contului serverului (`%APPDATA%\postgresql\pgpass.conf`), niciodată în repo / task / jurnal; dosarul lacătului
   `C:\Users\Public\paw-data\wa_lacat` existent. DSN-ul e fixat în lansator (pooler-ul Supabase, portul 5432, rolul `wa_colector.<ref>`, `sslmode=require`).
5. Proba: `"C:\Program Files\Python313\python.exe" -I -B C:\ProgramData\Gazpet\wa-colector\lansator.py --proba` → `OK: in job, perimetru strict, cod …`
   (verifică tot și NU pornește colectorul).
6. Task-ul: `bash scripts/server/task_nou.sh "WA colector (Gazpet)" C:/ProgramData/Gazpet/wa-colector/lansator.py 10` (= `grupuri_min` din
   `scripts/wa/wa_intervale.json`; de la 20270216a — înainte era 30). Limita unei treceri rămâne 25 de minute: o pornire care găsește trecerea anterioară
   încă în lucru iese (lacătul `lansator.lock`), deci o trecere lungă doar amână grupurile, nu le dublează.
Oprire de urgență: fișierul `OPRIT` în `C:\ProgramData\Gazpet\wa-colector\`. Ștergerea task-ului o face owner-ul.

Riscuri reziduale (de știut înainte de „da”):
- uneltele de pe server (`poll_fire.sh`: `wa_citeste` / `wa_send` / `wa_descarca`) NU iau încă lacătul tab-ului (`wa_lacat` neinstalat) și nu așteaptă după
  colector: lansatorul le vede doar la pornire. O unealtă pornită în timpul trecerii schimbă conversația → colectorul se oprește (`ABORT_CONVERSATIA_SCHIMBATA`,
  nimic scris), dar unealta cealaltă poate fi perturbată. Lucrul manual început în timpul trecerii e respectat de la conversația următoare (cel mult o
  conversație în curs, ~1–2 minute). Atomic ar fi doar cu lacătul tab-ului luat de TOATE uneltele. Recomandat înainte de pornire: `poll_fire.sh` /
  `manual.sh` să aștepte și după `wa_colector` (sau instalarea lacătului tab-ului în unelte);
- procesele fără linie de comandă vizibilă (alt context) nu sunt văzute de enumerare;
- perimetrul prinde DERIVA (cod editat, fișiere în plus, alt commit, drepturi lărgite), nu autentifică proveniența față de cine poate deja scrie în dosar;
- o trecere pornită la 21:59 poate rula până la ~22:24 (doar citire); deschiderea conversațiilor marchează mesajele ca citite în WhatsApp.

## Arhiva grupurilor (22.12.2026, propunerea nr. 1 din sinteza 15–22.12)
Fișierele `C:\Users\Public\paw-data\wa_observatii\AAAA-LL-ZZ_<grup>_.txt` (același nume ca înainte) le scrie acum `wa_arhiva_grupuri.py`, pornit de
lansatorul colectorului (punctul 13 din antetul lui), nu `arhiva_grupuri.sh` de la 21:55. Ce s-a stricat la vechea arhivă și ce face cea nouă:
- **tab ocupat** (15–19.12): arhiva veche pornea la 21:55 exact când colectorul automat (la 10 minute, până la 22:00) ținea tab-ul și renunța după 60 s →
  acum o pornește ACELAȘI lansator, la orele `ORE_ARHIVA` (07:30, 12:30, 17:30, 21:30 ora României), în locul unei treceri a colectorului: cele două nu se
  mai suprapun. Dacă tab-ul e totuși ocupat (o trimitere, lucru manual), arhiva așteaptă cel mult 5 minute (verifică la 20 s, nu atinge lacătul altuia,
  nu oprește niciun proces); o pornire amânată nu consumă încercări; cel mult 3 încercări pe oră programată, apoi colectorul își reia trecerile;
- **zile lipsă** (16.12, 20–22.12): arhiva veche depindea de bucla de urmărire a unei sesiuni pornite la 21:55 → acum rulează din Task Scheduler (prin
  lansator), iar o zi ratată se recuperează la rularea următoare din **marcajul** grupului (id-ul ultimului mesaj arhivat): citirea merge înapoi până la el
  (fereastra crește 60 → 180 → 500 de mesaje); dacă nici la 500 nu-l găsește, golul e ținut minte și scris ca avertisment în fișierele zilelor atinse;
- **mesaje repetate între zile** (18–19.12): arhiva veche lua ultimele N rânduri, fără fereastră pe zi → acum fiecare mesaj intră O SINGURĂ DATĂ (cheia =
  id-ul mesajului WhatsApp; ora + autor + text NU e identitate: două „Nu!” la aceeași oră sunt două mesaje), în fișierul zilei LUI (ora României);
- **același mesaj din 07.12 în fiecare zi** la „Raportare LOT2” (15–19.12): citirea veche a prins de fiecare dată începutul conversației (anunțul de criptare),
  deci tot ce vedea contul în acel grup era un singur mesaj; fie grupul n-a mai avut mesaje văzute de asistent, fie căutarea a deschis alt grup cu același
  nume (arhiva veche apăsa PRIMUL rezultat; vezi `ABORT_WRONG_CHAT` / `ABORT_NOT_FOUND` din 06–10.12) → acum identitatea e verificată ca la colector:
  în stocarea WhatsApp Web exact o conversație cu acest nume, de tip grup (altfel `IDENTITATE`, nimic citit), apoi deschiderea verificată
  (`CititorCdp.deschide_grup`: căutare, antet, „Info grup” ținut deschis), conversația adusă la mesajele recente și capătul reverificat după citire.
Fișierul unei zile: `CHAT: <grup>`, avertismentele golurilor, mesajele `[ZZ.LL.AAAA HH:MM] Autor: text` (rândurile următoare ale textului indentate, ca un
text extern să nu poată arăta ca un mesaj nou), apoi `CITIT_OK (N mesaje; ziua intreaga | citit pana la HH:MM)`. 0 mesaje = zi citită fără mesaje; un grup
necitit azi NU primește fișierul de azi. Starea fiecărui grup (`<stare>\<grup>.json`: marcajul, mesajele ultimelor 14 zile, golurile) se scrie atomic,
apoi fișierele zilelor se regenerează din ea (scrise doar dacă s-au schimbat). O stare stricată nu se suprascrie (`STARE_ILIZIBILA`, verificare umană);
un titlu care arată acum alt grup decât cel arhivat = `GRUP_SCHIMBAT`. Raportul rulării: `<stare>\jurnal_arhiva_AAAALL.log` (grup → mesaje noi /
eroare, fără textul mesajelor) + liniile numerice în jurnalul lansatorului (`arhiva: …`). Mesajele de sistem („X a adăugat pe Y”) nu sunt mesaje și nu
intră în arhivă (rămân numărate ca `lipsa` / `nemesaj`).
```
python -I -B -X utf8 scripts/wa/wa_arhiva_grupuri.py --grupuri <lista.txt> --iesire <dosar> --stare <dosar> --sonda      # prima trecere: nimic scris
python -I -B -X utf8 scripts/wa/wa_arhiva_grupuri.py --grupuri <lista.txt> --iesire <dosar> --stare <dosar> [--de-la AAAA-LL-ZZ]
```
Mediul: `WA_CDP_ASISTENT=9334`, `WA_LACAT_TAB_DIR` (obligatoriu), `WA_MANUAL_FISIER` (opțional). Coduri: `0` toate citite complet; `4` citite, cu goluri /
rânduri necitibile semnalate; `1` cel puțin un grup eșuat; `2` configurare; `5` oprită la lucru manual / la 22:00; `6` tab-ul ocupat până la termen; `7` noapte.

Instalarea (după merge și „da”-ul owner-ului; o face coordonatorul):
1. Actualizarea clonei `cod` (`fetch` + `checkout --detach origin/main`) și copia byte cu byte a lansatorului nou (pașii 2–3 de mai sus), apoi
   `lansator.py --proba` → trebuie să arate `arhiva scadenta (...)` sau `arhiva la zi (...)`, nu `arhiva lipsa din cod`.
2. **Sonda, cu omul de față** (tab-ul liber, colectorul între treceri): `--sonda` cu lista reală, ieșirea pe ecran: pe fiecare grup `ok`, `mesaje`,
   `ultimul`, `inceput_vazut`; `IDENTITATE` la un grup = două conversații cu același nume sau „Info grup” nerecunoscut → se lămurește înainte de pornire.
3. Prima rulare cu recuperarea zilelor lipsă: `--de-la 2026-12-20` (fără el: azi și 2 zile în urmă), manual, cu ieșirea verificată; apoi pornirile automate.
4. Oprirea arhivei vechi: în `claude-tasks\wa\poll_fire_v2.sh` linia `OPRIRE_NOAPTE` nu mai cheamă `arhiva_grupuri.sh` (fișierele ar fi rescrise în formatul
   vechi); `arhiva_grupuri.sh` se păstrează ca rezervă până la prima săptămână completă.

## Grupurile și urmărirea din ERP (20270216a, NEAPLICATĂ; decizia owner-ului 10.12.2026)
Specificația: `docs/wa/CONTINUITATE_WHATSAPP.md` §3.4 (grupurile, intervalele, identitatea) și §3.5 (urmărirea).
- Colectorul cere `wa.srv_lista_colectare()` (persoane + grupuri); fără migrarea 20270216a funcția lipsește = cod 3 (BD), nimic citit — deci codul se
  îmbină DUPĂ aplicarea migrării. Grupurile: la fiecare trecere, primele; persoanele: doar dacă au trecut 25 de minute (minus toleranța de 60 s = 24 min) de la ultima lor colectare — practic la a treia trecere, ~30 min.
- Un grup se deschide prin căutarea titlului EXACT (fără rezervă prin navigare), cu identitatea din stocarea WhatsApp Web (titlul unic + id-ul grupului)
  și din „Info grup” ținut deschis; mesajele primite poartă autorul (`autor_nume` / `autor_numar`).
- Urmărirea: `python -I -X utf8 scripts/wa/wa_urmarire_erp.py --config <fire.json> [--stare <dosar>] [--tick 180]` — fără browser, fără lacătul tab-ului
  (nu atinge WhatsApp), cu `WA_URMARIRE_DSN=postgresql://wa_cititor.<ref>@<pooler>:5432/postgres?sslmode=require` (fără parolă; pgpass).

Instalarea (DUPĂ aplicarea migrării de către coordonator, cu „da”-ul owner-ului; nimic din ce urmează nu îl face o sesiune de cod):
1. Parola rolului NOU `wa_cititor` (`ALTER ROLE wa_cititor PASSWORD '…'`, în afara repo-ului) și rândul lui în `pgpass`-ul contului serverului.
2. Grupurile în ERP (owner, prin RLS sau coordonatorul cu „da”): pe fiecare grup un rând `wa_contacte` (`tip = 'grup'`, `grup_jid` = id-ul „<cifre>@g.us”
   din stocarea WhatsApp Web, `eticheta_wa` = titlul EXACT) + un fir `wa_fire` pe contul `asistent`. Id-ul grupului: aceeași citire readonly a stocării ca
   `wa_lista_propunere.py` (o variantă a ei care listează și grupurile = pasul următor, dacă e nevoie).
3. Configurarea urmăririi (în afara repo-ului, ex. lângă `fire_urmarite.txt`): cheile din `fire_urmarite.txt` → `contact_id` din ERP; `autori_ignorati` =
   numele afișate ale owner-ului în grupuri (mesajele lui sunt „primite” pe contul asistentului).
4. Task-ul colectorului la 10 minute (pasul 6 de mai sus) și oprirea vechiului `poll_fire_v2.sh` (sesiunea coordonatoarei pornește `wa_urmarire_erp.py` în
   locul lui, cu același contract). Arhiva grupurilor de la 21:55 (`arhiva_grupuri.sh`) NU mai e pornită de urmărire: rămâne pasul coordonatoarei.
5. Prima trecere pe un grup = cu omul de față (forma „Info grup” e nesondată: un refuz `IDENTITATE` / `ABORT_GRUP_IDENTITATE` înseamnă sondă + ajustare).

## Securitate
- Ce se citește din WhatsApp e **conținut extern**: se stochează ca date; nimic de aici nu îl interpretează, nu îl execută, nu îl trimite mai departe.
- Colectorul nu scrie în casetă, nu apasă Enter, nu descarcă, nu apasă Escape (tab-ul poate fi comun cu alte unelte). Singurele acțiuni în pagină: navigarea
  la conversația contactului, deschiderea „Detalii contact” (ținut deschis cât se citește) + închiderea lui la final (butonul „Închide” / „Close” din containerul
  panoului, exact unul vizibil), derularea panoului de mesaje și apăsarea „Afişează mai mult” din bula unui mesaj restrâns (decizia owner-ului 09.12.2026;
  doar afișare, nimic trimis; vezi mai sus condițiile butonului și verificarea efectelor).
- `wa_lista_propunere.py` nu apasă nimic și nu deschide conversații: doar derulează bara laterală și reface poziția; citește stocarea locală doar cu
  tranzacții `readonly` (fără să creeze baza dacă lipsește).

## Propunerea listei de urmărire (runda 3)
```
python -I -X utf8 scripts/wa/wa_lista_propunere.py --iesire <dosar>\propunere.csv [--port <CDP>]     # implicit WA_CDP_ASISTENT; WA_LACAT_TAB_DIR obligatoriu
```
- Numele afișate = bara laterală (filtrul „Toate” activ, căutarea goală, numărul de rânduri citite = `aria-rowcount` al grilei, toate reverificate după
  derulare; poziția inițială refăcută și verificată; altfel refuz, cod 3, nimic scris). Bara se citește de DOUĂ ori, înainte și după stocare (aceleași nume,
  altfel `BARA_SCHIMBATA`); stocarea = o singură tranzacție `readonly` pe cele trei magazine. Tipul și numărul = stocarea locală a WhatsApp Web (aceleași
  date ca „Detalii contact”): `@g.us` = grup, `@lid` / `@c.us` = individuală,
  `@newsletter` = canal; contul propriu (`last-wid-md`) și „(Tu)” excluse. Un nume se leagă doar dacă e unic în bară și se potrivește cu exact o conversație
  (altfel „neclar”, numărat pe motive, nepropus). Numărul = `phoneNumber` al contactului, validat cu regula `wa_contacte`; altfel „număr nedeterminat”.
  Colectorul îl reverifică oricum în „Detalii contact” la fiecare citire.
- CSV (UTF-8 cu BOM): `nume_afisat, numar, sursa_numar, deja_in_lista, observatii` — DOAR individualele; numărul întreg doar aici. `deja_in_lista` rămâne
  goală: `wa_colector` nu are SELECT pe `wa_contacte` (postcondiția 20270209a); coordonatorul compară la inserare. Celulele care încep cu `= + - @` primesc
  un apostrof (`neutralizat_formula`). Pe ecran: un rezumat JSON (numărători, numerele MASCATE, niciun nume).
- Coduri: `0` = CSV scris; `2` = configurare (port, lacăt, ieșire); `3` = bara / stocarea ilizibilă sau instabilă (nimic scris); `1` = eroare neașteptată.
- Textele către BD trec prin parametri (psycopg) sau ca literali base64 în SQL static pe stdin (psql), niciodată concatenate ca text în SQL.
