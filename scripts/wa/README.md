# scripts/wa — jurnalul WhatsApp în BD și colectorul (migrarea 20270209a)

Specificația: `docs/wa/CONTINUITATE_WHATSAPP.md`. Scripturile WhatsApp propriu-zise (trimitere, citire, descărcare) stau **în afara repo-ului**, pe server;
aici e doar ce pot chema ele ca să scrie / citească starea în BD, plus colectorul independent de Claude. Nimic de aici nu trimite mesaje.

## Fișiere
- `wa_jurnal.py` — modulul de jurnalizare: ajutătoare pure (aceeași regulă ca funcțiile SQL `public.wa_*`: numărul canonic, textul canonic + sha256, noaptea
  22–07 Europe/Bucharest fără tzdata), apelurile funcțiilor de server `wa.srv_*`, stratul de conexiune, **cheia durabilă a intenției** (`cheie_intentie`),
  **protocolul trimiterii** (`trimite_protocol`) și un CLI mic pentru scripturile shell / vechi.
- `wa_colector.py` — colectorul: la fiecare trecere mătură lacătele expirate în `expediere` (devin `incert`), ia lista albă (`wa.srv_lista_alba`), deschide fiecare
  conversație (după număr; verifică titlul antetului: eticheta exactă sau numărul canonic COMPLET), citește ultimele N mesaje (fereastră suprapusă), le scrie
  într-un lot (deduplicare în BD), apoi — DOAR după persistare — salvează reperul (`wa.srv_colectare_stare`) și verifică răspunsul.
- `wa_extrage_rand.js` — extractorul rulat în browser pe toate rândurile conversației (un obiect pe rând, eroarea unui rând = `{eroare}`; textul fidel, pe părți;
  semnalele direcției; scheletele virtualizate). Forma DOM-ului pe care se bazează: `docs/wa/CONTINUITATE_WHATSAPP.md` §3.1.
- `wa_lista_propunere.py` — propunerea listei de urmărire (runda 3): conversațiile INDIVIDUALE deschise pe contul asistentului → CSV de previzualizare
  (doar citire, fără BD; inserarea în `wa_contacte` / `wa_fire` o face coordonatorul). Vezi secțiunea de mai jos.
- `test_wa_jurnal.py`, `test_wa_colector.py`, `test_wa_lista_propunere.py` — fără BD, fără WhatsApp: `python -m unittest discover -s scripts/wa -p "test_*.py"`.
- `test_wa_extrage_rand.mjs` — extractorul pe un DOM SINTETIC după forma reală (jsdom) + clasificarea Python cap-coadă: `REDARI_JSDOM_DIR=<jsdom> node scripts/wa/test_wa_extrage_rand.mjs`.
- `mutanti_wa_colector.py` — mutanții legării (antet, număr, cheie, direcție, schelete, ore deduse, citire, extindere), ai extractorului, ai apăsării și ai
  propunerii listei, pe o copie temporară:
  `python -X utf8 scripts/wa/mutanti_wa_colector.py --jsdom <jsdom>` (cod 0 = toți prinși).
- `scripts/pglite/test_wa_jurnal_sql.mjs` — execută în PGlite SQL-ul pe care modulul îl dă lui psql (valori grele, 1 MB, lot de 500, injecție, NUL).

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
  `data-id` = doar id-ul hex), iar două contacte pot avea același nume salvat: navigarea după număr + titlul = eticheta exactă sau numărul, apoi „Detalii contact”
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
python -I -X utf8 scripts/wa/wa_colector.py --o-data [--n 40] [--doar-cont asistent]     # o trecere (Task Scheduler, la 5–10 minute)
python -I -X utf8 scripts/wa/wa_colector.py --interval 300                                 # buclă
```
Ieșirea: o linie JSON pe conversație (numărători, coduri; **niciodată textul mesajelor**) și un rezumat al trecerii. Codul procesului (`--o-data`, pentru
Task Scheduler): `0` = lista albă citită și toate conversațiile ok ȘI complete; `4` = toate ok, dar cel puțin o citire neconcludentă (zero rânduri, rânduri
nerecunoscute, limita derulării, începutul neconfirmat …); `1` = cel puțin o conversație eșuată sau un gol nesemnalat; `2` = configurare (inclusiv lacătul
lipsă); `3` = BD / lista albă ilizibilă (NU „zero conversații”). Reperul se mută DOAR pe o citire curată (nimic nepersistabil, fără conflicte /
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
