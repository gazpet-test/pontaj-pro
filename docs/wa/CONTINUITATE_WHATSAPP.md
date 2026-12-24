# WhatsApp: starea conversațiilor asistentului în baza de date (nu în sesiunea Claude)

Decizia owner-ului, 06.12.2026 (după dezbaterea Jakarinos + Gemini): varianta **C** — stare durabilă în BD, colector independent pe server,
expeditor unic = rolul „chat”. Retenție: conținutul mesajelor până la închiderea firului + 90 de zile, apoi șters; rămâne rezumatul deciziilor.
Pagina din ERP e vizibilă DOAR owner-ilor.

Trei livrări separate, toate DRAFT, nimic aplicat pe producție:
1. **PR-BD** — migrarea `supabase/migrations/20270209a_wa_continuitate.sql` (+ revenirea, scheletul, proba PGlite, dry-run-ul pe clonă, preview-ul).
2. **PR-scripturi** — `scripts/wa/`: modulul Python de jurnalizare (`wa_jurnal.py`) chemat de scripturile WhatsApp existente + colectorul (`wa_colector.py`).
3. **PR-ecran** — `src/WaFirePagina.jsx`: fila „💬 WhatsApp” din Modulul Administratorului (owner-only).

## 1. Modelul (migrarea 20270209a)

| Tabel (public) | Ce ține | Cine scrie |
|---|---|---|
| `wa_contacte` | persoana internă (`employees.id`) → numărul canonic (cifre cu prefixul de țară) + eticheta conversației. **Singurul loc cu telefoane.** | owner (RLS + trigger); nu se șterge (`activ = false`) |
| `wa_fire` | contact + cont (`owner` / `asistent`) + temă: acordul aplicabil (text + referință), întrebarea deschisă (+ ora), promisiunile, termenul de revenire, starea `deschis` / `asteapta` / `inchis`, rezumatul deciziilor, `versiune` (CAS) | owner (RLS); serverul prin `wa.srv_fir_deschide` / `wa.srv_fir_actualizeaza` |
| `wa_mesaje` | jurnalul: cont, direcție, tip, ora mesajului, text, referința atașamentului, `cheie_sursa` (unică pe cont), `colectat_la` ≠ `prelucrat_la`, `sters_la` (retenție). **Conținut extern**: nicio funcție nu îl interpretează. | serverul (`wa.srv_mesaje_scrie`, marcarea `sent`); owner-ul doar prelucrarea (`wa_owner_mesaj_prelucrat`) |
| `wa_trimiteri` | coada: `cheie_idempotenta` (UNIQUE, stabilă la reîncercare) + `text_hash`, stări `queued → sending → dry_run_ok → expediere → sent / failed / incert`, lacăt (`lacat_pana`, `lacat_generatie`, `lacat_de`), acordul de noapte, rezultatul, jurnalul (`mesaj_id`) | serverul (`pune / preia / marcheaza / lacate_expirate`), owner-ul (`wa_owner_trimitere_pune`, `wa_owner_trimitere_rezolva` pentru `incert`) |
| `wa_colectari` | progresul colectorului pe (contact, cont): reperul persistat (ora luată din mesaj; nu se dă înapoi: `REPER_VECHI`), ultima colectare / reușită, golul semnalat | serverul (`wa.srv_colectare_stare`) |

Vederea `public.v_wa_fire_rezumat` (security_invoker): firul + ultimul trimis / primit, mesaje neprelucrate, trimiteri incerte / în curs, termen depășit,
„așteaptă de peste 3 zile”, starea colectării. O singură definiție pentru ecran (L19).

**Rolul `wa_colector`** (LOGIN, fără parolă la creare — `PASSWORD NULL` —, NOINHERIT, NOBYPASSRLS, 3 conexiuni, `statement_timeout` 20 s): zero drepturi pe tabele;
USAGE doar pe schema nouă `wa`, EXECUTE doar pe `wa.srv_*`. Funcțiile de server sunt SECURITY DEFINER ale lui `postgres`; `anon` / `authenticated` /
`service_role` nu pot numi schema `wa`. Poarta e drepturile (USAGE + EXECUTE, verificate de postcondiții și de amprenta globală L15), nu o verificare de
identitate în corp. De ce LOGIN și nu NOLOGIN: scripturile de pe server trebuie să se conecteze cu *ceva*; un rol NOLOGIN ar însemna conexiune ca `postgres` +
`SET ROLE`, adică parola lui `postgres` pe server — exact ce evităm. Parola rolului o pune coordonatorul după aplicare (`ALTER ROLE wa_colector PASSWORD '…'`,
în afara repo-ului; pe server stă în `pgpass`, niciodată în repo). Pe producție `postgres` e NOSUPERUSER: PostgreSQL ≥ 16 îi dă automat ADMIN OPTION pe rolul creat
(INHERIT FALSE, SET FALSE); postcondiția și revenirea acceptă EXACT această apartenență și nimic altceva.

**Lacătul trimiterii și efectul extern.** `sending` / `dry_run_ok` = nimic n-a plecat (Enter neapăsat; o ciornă rămasă în casetă o șterge dry-run-ul următor): un
lacăt expirat se poate prelua din nou (generația crește, vechiul executor nu mai poate marca). `expediere` = executorul marchează imediat ÎNAINTE de Enter: de aici
efectul extern poate să fi început, deci un lacăt expirat în `expediere` NU se repreluă — devine `incert` (la următoarea preluare sau la măturarea
`wa.srv_lacate_expirate`, chemată de colector la fiecare trecere), iar owner-ul verifică conversația și rezolvă. CDP + BD nu dau „exact o dată”; dau „cel mult o
dată, cu incertitudinea făcută vizibilă”.

**Ordinea lacătelor** (aceeași pe toate căile, cu FK-urile numărate): contact → fir → trimitere → mesaje. Contactul se ține `FOR NO KEY UPDATE` la colectare,
progres și deschiderea firului (serializează loturile / progresul / firele aceleiași conversații), iar retenția ține firele `FOR NO KEY UPDATE`: ambele sunt
compatibile cu KEY SHARE-ul verificării FK a unui mesaj inserat concurent de confirmarea `sent`, deci confirmarea nu așteaptă niciodată colectarea și nu se poate
forma ciclul colectare ↔ confirmare (runda 3). Deschiderea firului: contactul + `ON CONFLICT` pe indexul parțial (două deschideri simultane: a doua primește
firul existent, nu 23505). Proba cu două sesiuni reale (cluster dispensabil, cu alt superuser bootstrap decât `postgres`):
`supabase/tests/20270209a_wa_continuitate_concurenta.sh` (inclusiv aplicarea / revenirea ca `postgres` NOSUPERUSER).

**Nimic nu se șterge**: DELETE / TRUNCATE sunt refuzate pe toate cele 5 tabele pentru oricine (inclusiv `postgres`). Retenția (`wa.curatare_retentie`)
golește textul / atașamentul mesajelor și textul trimiterilor terminale ale firelor închise de peste 90 de zile și al mesajelor fără fir de peste 90 de zile de la
colectare; eligibilitatea se calculează din starea firului (închis de peste 90 de zile), nu din „firul deja golit”: o trimitere `incert` rezolvată după golire sau
un jurnal scris atunci se golesc la rularea următoare. Firul pierde întrebarea și promisiunile, păstrează tema, acordul, rezumatul deciziilor și se îngheață (nu
se mai redeschide). Trimiterile `incert` / în curs nu se golesc până nu devin terminale. Fără cron în acest PR: pornirea periodică
(`SELECT wa.srv_curatare_retentie(NULL)` din colector sau pg_cron) e o propunere separată.

**Marcajul de operație** (`wa.op`, `set_config` local DOAR în funcțiile neexpuse din schema `wa`): trigger-ele BEFORE pe `wa_mesaje`, `wa_trimiteri`,
`wa_colectari` refuză orice scriere fără marcajul potrivit (și pe `postgres`). Condițiile pe marcaj sunt evaluate cu `IS NOT TRUE` / `IS DISTINCT FROM`
(un marcaj lipsă = NULL ≠ permis; bugul găsit de dry-run în runda 1).

**Poarta 0e** (`scripts/control_0e.sql`, rulată de runner după COMMIT): nicio funcție din `public` executabilă de `anon` / `authenticated` nu poate conține
`set_config`. De aceea RPC-urile owner care scriu cu marcaj (`wa_owner_trimitere_rezolva`, `wa_owner_mesaj_prelucrat`) sunt învelișuri fără marcaj: cer
owner-ul (`wa_apelant_owner()`, adică `auth.uid()`, altfel 42501) și cheamă `wa.owner_trimitere_rezolva` / `wa.owner_mesaj_prelucrat` (EXECUTE doar `postgres`,
nici `wa_colector`), care recitesc ele identitatea din `auth.uid()` și pun marcajul. Semnăturile și răspunsurile RPC-urilor publice nu s-au schimbat (ecranul și
scripturile le cheamă la fel). Postcondiția migrării verifică regula înainte de COMMIT (altfel migrarea s-ar comite și livrarea ar rămâne neîncheiată, cod 30).

## 2. Protocolul trimiterii (scriptul `wa_send` + modulul `wa_jurnal`)

1. **Înainte** de orice acțiune în browser: `wa.srv_trimitere_pune(cheie, cont, contact, fir, text)` — cheia UUID e a intenției (aceeași la reîncercare);
   răspuns `existent = true` = intenția e deja în coadă; `CONFLICT_CHEIE` = aceeași cheie cu alt text / cont / contact / fir → oprire.
2. `wa.srv_trimitere_preia(cheie, executor, secunde, acord_noapte, NULL)` → `sending` + generația lacătului; `OCUPAT` (alt executor, lacăt viu),
   `TERMINAL` (sent / failed / incert: nu se retrimite), `NOAPTE` (22–07 Europe/Bucharest fără acordul explicit al owner-ului pentru acest mesaj).
   Răspunsul aduce numărul, eticheta și textul canonic (hash-ul = `wa_text_hash`).
3. Dry-run în browser (textul din casetă = textul canonic) → `marcheaza(cheie, generatie, 'dry_run_ok', …)`.
4. Imediat înainte de Enter → `marcheaza(…, 'expediere', …)` (de aici efectul extern poate începe; un lacăt expirat aici = `incert`, nu repreluare).
5. Enter → confirmare: `SENT_OK` → `marcheaza(…, 'sent', rezultat, ora, cheia_sursa)` (scrie și rândul de jurnal, atomic; cheia sursei dată e legată doar dacă
   mesajul existent pe ea e compatibil, altfel se folosește cheia sintetică `trimitere:<cheie>` și se raportează); `ABORT_*` înainte de Enter → `'failed'`;
   semnul roșu al WhatsApp după Enter → `'failed'`; fără bifă / eroare de rețea / proces mort → `'incert'` (L05: necunoscut ≠ eșec; se verifică conversația;
   owner-ul rezolvă din ecran).
6. Generația veche (lacăt expirat în `sending` / `dry_run_ok`, repreluat de alt executor) = `GENERATIE_VECHE`: vechiul executor nu mai poate marca nimic.

## 3. Colectorul (`scripts/wa/wa_colector.py`)

Proces pe server, independent de Claude: la fiecare N minute, pentru fiecare rând din `wa.srv_lista_alba()` (contactele active cu fire nedeschis-închise):
deschide conversația (după număr, verifică antetul), citește ultimele K mesaje (fereastră suprapusă), le trimite într-un lot la `wa.srv_mesaje_scrie`
(deduplicare pe `cheie_sursa`; un mesaj editat nu suprascrie originalul, e raportat „diferit”), apoi — DOAR după persistare — `wa.srv_colectare_stare` cu reperul
(cea mai nouă cheie persistată). Dacă reperul anterior nu e în fereastră (trafic posibil pierdut după o pauză), recitește o fereastră de 3× și, dacă tot nu îl
găsește, semnalează **golul** (`gol_semnalat_la` + nota), nu îl ascunde. Conexiunea: rolul `wa_colector`, din `pgpass` / variabila de mediu documentată în
`scripts/wa/README.md`. Fără secrete în repo.

### 3.1 Forma DOM-ului WhatsApp Web și legarea mesaj → conversație (v2, 08.12.2026)

Prima trecere supravegheată (08.12, contul asistent, conversația de probă) a dat `cheie_invalida` pe toate rândurile: `data-id` nu mai conține prefixul
`true_/false_` și nici JID-ul conversației. Sonda (doar citire, conținut mascat) pe conversația de probă a arătat forma de mai jos; colectorul v2 se bazează
DOAR pe ea, iar orice altă formă iese pe o categorie de refuz (nu ca mesaj greșit):

| Ce | Forma reală (08.12.2026) | Cum o folosește colectorul |
|---|---|---|
| Titlul | `#main header [data-testid="conversation-info-header-chat-title"]` (numele salvat al contactului) | la deschidere și în FIECARE instantaneu (același apel JS cu rândurile) |
| Numărul | „Detalii contact”: `[data-testid="chat-info-drawer"] … [data-testid="contact-info-secondary-title"]` = `+40 7xx xxx xxx` (cu marcaje de direcție) | panoul ținut DESCHIS pe toată citirea (derularea merge), numărul capturat în FIECARE instantaneu; titlul NU e identitate, nici când arată ca un număr (omonime, nume salvat „+40…”); închiderea doar cu butonul din `drawer-right` care conține panoul |
| Id-ul | `[role=row] > [data-id]` = hex majuscule 20–32 (22 = WhatsApp Web, 32 = telefon), `data-testid="conv-msg-<același id>"` | cheia sursei; altă formă / testid diferit = `cheie_invalida` |
| Sistem | anunțul de criptare are și el id + `[data-testid="system_message"]`; textul în `span[dir]` („Mesajele **ş**i apelurile…”, ş/ţ cu SEDILĂ) | `nemesaj` dacă textul e recunoscut, altfel `nerecunoscut`; începutul conversației |
| Schelete | rândurile aflate la mai mult de ~un ecran de fereastra vizibilă: id fără `msg-container` (înălțimea păstrată); toate rândurile încărcate ale conversației rămân în DOM (unele ca schelete) | `neincarcat` = aparițiile pe instantanee (NU lipsă); conținutul vine din instantaneul în care sunt randate; cele rămase nerezolvate după derulare sunt aduse în ecran pe rând (pasul de completare, cu limită; titlul și numărul din „Detalii contact” verificate în același apel JS cu derularea); ce rămâne = `nerezolvate` (lipsă semnalată) |
| Direcția | NU mai există `message-in` / `message-out`; trimise: bife în `msg-meta` (`aria-label` „Citit” / „Livrat” …), „Tu:” la primul din grup, `tail-out`, bula la dreapta; primite: `msg-meta` fără stare, „<titlu>:”, `tail-in`, bula la stânga. Părintele flex al `msg-container` are `align-items: flex-end` (trimise) / `flex-start` (primite); cu fereastra îngustă (945 px, „Detalii contact” deschis) bulele documentelor stau la +12 / -22 px de centru (sub pragul de 40) | minim 2 semnale concordante, niciunul contrar; așezarea (alinierea calculată + poziția) = UN semnal, contrazis = pe ambele părți |
| Ora | `data-pre-plain-text` „[HH:MM, ZZ.LL.AAAA] Expeditor: ” pe `.copyable-text` EXTERIOR; documentele / media fără text NU îl au (doar „HH:MM” în `msg-meta`) | zilele candidate = intersecția dintre intervalul din separatoare și zilele dintre marginile vecine (orele sigure ale rândurilor confirmate, inclusiv restrânse / cu direcție incertă; în ora dublată marginea = ambele momente posibile); momentul trebuie să fie unic și între margini |
| Text pe mai multe rânduri | `span.selectable-text` > `<span>linie</span><span>\n</span><span><ul><li><span … data-pre-plain-text="* ">…</span></li>\n…</ul></span>` | o singură parte, „* ” pus în text, liniile întregi |
| Text restrâns | `DIV[role=button][data-testid="caption-read-more-button"]` („Afi**ş**ează mai mult”, ş cu sedilă, fără copii), frate cu textul trunchiat (terminat cu „…”) în `.copyable-text[data-pre-plain-text]`, în `msg-container` (sondă 09.12.2026). Apăsat: butonul dispare în < 600 ms, textul crește (762 → 1235 de caractere), textul vechi fără „…” e prefixul celui nou, adresa / dialogurile / meniurile neschimbate, extinderea rămâne după derulare | cititorul apasă DOAR acest buton (unic în elementul cu `data-id`, în `msg-container`, fără link / text / câmp editabil deasupra, etichetă cunoscută), în același apel JS cu verificarea titlului și a numărului, apoi recitește (cu limită) și verifică efectele; textul întreg se persistă doar dacă continuă textul restrâns (prefix, aceeași oră, mai lung): `extinse_ok`; altfel `extinse_esuat` (lipsă semnalată pe cheie) |
| Media | `document-thumb` (+ `title` „Descarcă / Vezi „nume””), `image-thumb`, `video-content` | tipul mesajului |
| Cont de afaceri (09.12) | „Detaliile contactului” fără `contact-info-secondary-title`: numărul e în cardul „despre și număr” — `[data-testid="container_with_separator"] [data-testid="selectable-text"] span`; în același panou, lista grupurilor comune (`listitem` / `chat-subtitle`) conține numerele ALTOR oameni | numerele se iau din subtitlu ȘI din card, fără listele de grupuri; regula rămâne: TOATE numerele = numărul cerut, cel puțin unul (același selector în extractor, `_JS_ADUCE`, `_JS_EXTINDE`) |
| Bule fără text (09.12) | mesajul șters: `svg title` „ic-block” + „Ai **ş**ters acest mesaj” / „Acest mesaj a fost **ş**ters”; afișarea unică primită: „wds-ic-view-once” + „Ai primit un mesaj cu afi**ş**are unică. Pentru mai multă confiden**ţ**ialitate, îl po**ţ**i deschide doar de pe telefon.” + butonul „Află mai multe”; ora doar în `msg-meta` (și o oră ascunsă în bulă) | extractorul dă `icone` (titlurile SVG din afara `msg-meta`) și `nota` (textele proprii ale bulei, fără `msg-meta` / butoane / ora ascunsă); colectorul cere AMBELE semnale, textul EXACT: șters = `nemesaj` (cheia rămâne în fereastră, ține locul reperului), afișare unică = mesaj `tip = altul` fără text; altfel `nerecunoscut` |
| Doar emoji (09.12) | `DIV[data-testid="selectable-text"]` > `span` > `img[alt]`, fără `span.selectable-text` | folosit DOAR când rândul n-are `span.selectable-text` și nicio media (textul celorlalte mesaje rămâne neschimbat) |
| Mesaje temporare (09.12) | mesaj de sistem cu id: „<nume> folose**ş**te un timer implicit pentru mesajele temporare în conversa**ţ**iile noi. …” | recunoscut pozitiv (ancorat, cu capătul propoziției) = `nemesaj` |
| Separatoare de zi | „duminică” / „Ieri” / „Azi” = DIV fără `role` / `data-testid`, frate cu rândul împachetat, înaintea primului rând PREZENT al zilei; randate și lângă schelete (sondă 08.12, 23:20) | extractorul dă fiecărui rând marcajele de dinaintea lui (în ordinea documentului); colectorul rezolvă eticheta față de ziua citirii (browserul în fusul `Europe/Bucharest`, altfel citirea se oprește; data lui = ziua României la deschidere, înainte și după captură): „Azi” / „Ieri” / ziua săptămânii doar pentru 2–6 zile în urmă / „ZZ.LL.AAAA” / „Z lună AAAA”; orice alt marcaj (și „N mesaje necitite”, forma „/”, fără an, din viitor) nu dă nicio margine. Ziua unui rând = INTERVAL, doar din poziția separatoarelor prezente: jos = separatorul de dinainte, sus = separatorul de după minus o zi (un separator lipsă doar lărgește intervalul); intersecția pe instantanee; separatoare necrescătoare, interval gol sau un rând cu oră sigură în afara intervalului lui = TOATE separatoarele ignorate |

Reguli (L11 / L12 / L18): cheia = id-ul mesajului (cu `conv-msg-<id>` obligatoriu); conversația = cea deschisă după număr, cu titlul confirmat și numărul
dovedit în FIECARE instantaneu (panoul = exact numărul, și pentru titlurile numerice); un instantaneu neconfirmat (și cu zero rânduri) sau un rând cu alt expeditor
anulează citirea; ora dedusă doar dacă MOMENTUL e unic (ora dublată de la trecerea la ora de iarna = nededusă); direcția fără două semnale concordante, textul restrâns, scheletele nerezolvate și orele
nededuse NU se persistă și se semnalează durabil ca lipsă (reperul rămâne). Proba fără BD a cititorului pe conversația de probă (08.12): citire completă cu
începutul confirmat, direcțiile și orele monotone; rămân semnalate un mesaj restrâns și trei mesaje fără text de la capăt, a căror zi e ambiguă (07 sau 08.12).

Runda 2 (proba reală a coordonatorului, 08.12 19:19: 17 persistate, 3 ore nededuse, 1 mesaj restrâns, `neincarcat 24`): cauza celor 3 = singurul mesaj
datat de după ele (azi 07:48) era restrâns, deci nu servea ca margine, iar marginea de sus devenea momentul citirii (07 sau 08.12). Reparații: ora sigură a
oricărui rând confirmat (și restrâns / cu direcție incertă) e margine; ziua din separatoarele reale („Ieri”); pasul de completare pentru scheletele rămase.
`neincarcat 24` nu era lipsă (toate scheletele rezolvate din alte instantanee). Pe forma reală (fixture-ul `conversatia_de_proba` din test): 20 de mesaje
persistate, 0 ore nededuse; rămâne semnalat doar mesajul restrâns. Proba fără BD a cititorului pe DOM-ul real (08.12, 23:50, fereastra de 945 px) a
arătat încă o problemă: documentele trimise ieșeau `directie_incerta` (bula la +12 px de centru, deci doar bifele ca semnal) → semnalul de așezare ia și
alinierea calculată a containerului. După reparații, aceeași probă: 20 de mesaje cu zi și oră, 0 nededuse, 0 direcții incerte, 0 schelete rămase.

Runda 3 (decizia owner-ului 09.12.2026, W1 = A): colectorul apasă singur „Afişează mai mult” și salvează textul ÎNTREG (vezi rândul „Text restrâns”).
Proba reală a coordonatorului (08.12 22:22) avea `restrans 5` = un singur mesaj pe 5 instantanee; de acum lipsa se numără pe CHEI (`extinse_esuat`), nu pe apariții.
Proba fără BD pe DOM-ul real (09.12, contul asistent, contactul de probă 1): fără extindere 2 mesaje restrânse (9 apariții), 20 persistabile, incomplet; cu
extindere 2 apăsări, 2 extinse (`extinse_ok 2`, `extinse_esuat 0`), 22 de mesaje, lipsă 0, citire completă.

Runda 4 (prima trecere cu BD pe toate cele 15 conversații ale contului asistentului, 09.12 12:24, `--o-data --n 40`): 13 ok (9 complete), ~163 mesaje
inserate, 0 dubluri. Sonda (doar citire, conținut mascat) a lămurit restul: contactele 3 și 4 = conturi DE AFACERI (numărul în alt loc al panoului: refuzul
`IDENTITATE` era corect, verificarea citește acum și cardul, fără să se relaxeze); `nerecunoscut` = notificarea mesajelor temporare (5), mesaje șterse și mesaje
doar cu emoji (7), un mesaj cu afișare unică (14) — rândurile „Bule fără text”, „Doar emoji”, „Mesaje temporare” de mai sus. `neincarcat` mare (6: 109,
14: 226) = aparițiile scheletelor pe instantanee într-un istoric lung, NU lipsă (`nerezolvate 0`, `schelete_rezolvate` 40 / 39); contactul 6 avea reperul
mutat (incomplet doar din cauza unui text compus), contactul 14 nu (din cauza celor 3 rânduri nerecunoscute, acum recunoscute). Testul `IstoricLung`
simulează trei treceri pe un istoric virtualizat (fereastra de 40, apoi 10 mesaje noi, apoi 90 > fereastra → recitire de 120): reperul avansează de fiecare
dată, fără goluri; peste recitire, golul e semnalat (nu ascuns). Un mesaj-reper șters între treceri nu mai produce un gol fals (cheia ștearsă e în fereastră);
aceeași cheie cu conținut într-o captură și ștearsă în alta = conflict (nimic salvat).

### 3.3 Pornirea automată (W3, decizia owner-ului 09.12.2026)

Zilnic 07:00–22:00 ora României, la 30 de minute, prin lansatorul `scripts/server/wa_colector_lansator.py` (Task Scheduler, creat DOAR cu
`scripts/server/task_nou.sh`). Lansatorul nu pornește nimic în afara ferestrei, cu `OPRIT`, cu lucru manual pe WhatsApp (`.wa_manual` mai nou de 15 minute),
cu lacătul tab-ului luat sau cu altă unealtă WhatsApp în lucru; nu se suprapune cu el însuși; rulează colectorul cu mediul construit de la zero (fără parolă:
`pgpass`) și cu limită de timp; la depășire oprește colectorul și driverul browserului și eliberează lacătul tab-ului doar dacă e al copilului oprit; jurnalul
lunar are doar numărători și coduri. Instalarea și riscurile reziduale: `scripts/wa/README.md`, secțiunea „Pornirea automată (W3)”.

### 3.2 Propunerea listei de urmărire (W2, 09.12.2026)

Decizia owner-ului: persoanele cu care contul asistentului are deja conversații INDIVIDUALE intră în lista de urmărire (grupurile nu acum). Unealta
`scripts/wa/wa_lista_propunere.py` scrie doar un CSV de previzualizare; inserarea în `wa_contacte` / `wa_fire` o face coordonatorul. Sondă (doar citire):
rândurile din bara laterală (`#pane-side [role=row]`, virtualizate, ~24 randate din 28, numitorul în `aria-rowcount` al grilei) NU au niciun semn sigur de tip
(un grup cunoscut apărea fără avatar de grup și fără „Expeditor:” în previzualizare), iar „Detalii contact” cere deschiderea conversației (care marchează
mesajele citite). Sursa tipului și a numărului = stocarea locală a WhatsApp Web (IndexedDB `model-storage`, doar citire: `chat` cu id `@g.us` / `@lid` /
`@newsletter`, `contact` cu numele salvat și `phoneNumber` „<cifre>@c.us”, `group-metadata`, contul propriu din `last-wid-md`), legată de numele afișat în
bară doar dacă numele e unic în bară și se potrivește cu exact o conversație; altfel „neclar” (numărat, nepropus). Rolul `wa_colector` nu are SELECT pe
`wa_contacte` (postcondiția 20270209a), deci `deja_in_lista` rămâne goală. Proba pe contul asistentului (09.12): 28 de rânduri = numitorul; 15 individuale
cu număr, 11 grupuri, 1 cont propriu, 1 neclar.

### 3.x Deschiderea conversației fără reîncărcarea paginii (decizia owner-ului, 09.12.2026)

Până acum colectorul naviga la `web.whatsapp.com/send?phone=<număr>` pentru FIECARE conversație: toată aplicația se reîncărca (lent, pagina „clipea”). Acum:
1. **O dată pe trecere** (prima deschidere): pagina trebuie să fie încărcată și logată (`#side` + `#pane-side`); dacă nu e, o singură încărcare a paginii
   (numărată `incarcari_pagina`); tot nu = `ABORT_WHATSAPP_NEINCARCAT`, ținut minte pe toată trecerea (conversațiile următoare refuză fără altă încărcare).
2. **Stare curată la fiecare deschidere**: „Detalii contact” rămas deschis (conversația anterioară / un om) se închide strict, ca la final (exact butonul
   „Închide” din panou, dispariția verificată; altfel refuz); caseta de căutare se golește dacă are text.
3. **Căutarea**: în caseta din bara laterală (DOAR `#side`; caseta de scris mesaje e în `#main` și nu e atinsă) se scriu cifrele numărului (fără Enter).
   Rezultatele se citesc până la două citiri identice consecutive (recunoscute dar niciodată stabile = `ABORT_CAUTARE`); fiecare rezultat e în secțiunea
   ultimului antet dinaintea lui („Conversaţii” / „Chats”, „Contacte”, „Mesaje”; ORICE alt text vizibil din afara rândurilor de rezultat — rând sau element
   simplu, de ex. „Mesaje (2)” — = secțiune necunoscută; titlurile SVG ale iconițelor nu contează). Se apasă DOAR rezultatul unic din „Conversaţii” al cărui
   titlu = eticheta exactă sau numărul (regula `antet_confirma`); zero sau mai multe = `ABORT_CAUTARE` (nimic scris). Un rezultat din „Mesaje” nu se apasă
   niciodată (ar deschide conversația la un mesaj vechi). Rândul de apăsat vine împreună cu lista recitită în ACELAȘI apel JS; lista trebuie să fie identică
   cu cea stabilă (și `alege_rezultat` reaplicat pe ea), altfel nimic apăsat; clicul e unul real (Playwright) pe acel element.
4. **Schimbarea conversației**: după clic, antetul trebuie să confirme contactul ȘI niciun rând al conversației de dinainte să nu mai fie în `#main` (două
   contacte cu același nume salvat au același titlu); altfel `ABORT_WRONG_CHAT`. Excepție: dacă antetul confirma contactul deja ÎNAINTE de clic (conversația
   țintă e chiar cea afișată), rândurile nu se schimbă — se acceptă după câteva verificări, iar identitatea o decide numărul din „Detalii contact” (un contact
   omonim = refuz `IDENTITATE`, nimic scris). Apoi caseta se golește (verificat; altfel `ABORT_CAUTARE_NEGOLITA`, nimic citit). Caseta se golește la orice
   ieșire de după scriere; o golire eșuată și după un abandon e raportată (`ABORT_CAUTARE_NEGOLITA … dupa: ABORT_CAUTARE …`), iar `termina()` mai încearcă
   o dată la final.
5. **De la mesajele recente**: după deschiderea „Detalii contact” și înaintea primei capturi, panoul conversației se derulează la capăt până la trei citiri
   consecutive la capăt cu aceeași înălțime (WhatsApp încarcă mesajele mai noi); altfel `ABORT_CAPAT_NECONFIRMAT`, nimic citit. Contează mai ales când
   conversația țintă era deja deschisă și rămăsese derulată în istoric de trecerea anterioară. Stabilitatea nu dovedește singură capătul (DOM-ul nu are un
   marcaj sigur al „ultimului mesaj”), deci DUPĂ citire, la cel puțin 5 s de la deschidere, panoul e adus iar la capăt și se face o captură verificată:
   mesajele mai noi apărute între timp (încărcate sau doar schelete — un schelet nou e numărat nerezolvat, deci lipsă semnalată) sunt adăugate citirii
   (legate de ce s-a citit) sau, fără cheie comună, citirea devine incompletă (`CAPAT_MUTAT`,
   reperul nu se mută, lipsa e semnalată). Ce s-ar încărca după această verificare rămâne după reper și e citit la trecerea următoare (fereastra suprapusă).
6. **Identitatea, neschimbată**: titlul capturii (`antet_confirma`, `ABORT_WRONG_CHAT`), „Detalii contact” deschis și ținut deschis, numărul dovedit din panou
   în fiecare instantaneu (`instantaneu_confirmat`). Nimic nu se scrie fără ele.
7. **Rezerva**: interfața căutării lipsă (nicio casetă / mai multe), caseta care nu se golește la început sau rezultate fără niciun antet recunoscut =
   navigarea după număr, ca înainte, O SINGURĂ DATĂ pentru acea conversație (fără reluarea căutării). Numărată: `deschidere_rezerva` pe conversație,
   `deschideri_rezerva` în rezumatul trecerii (alături de `deschise_prin_cautare`).

**Nesondat pe DOM-ul real** (colectorul real nu a fost rulat în această lucrare): textele antetelor secțiunilor și forma lor (rând sau element simplu) — proba
jsdom acoperă ambele forme. Dacă WhatsApp schimbă interfața căutării, efectul e unul din două, ambele fără date greșite: (a) antetele nu mai sunt
recunoscute / caseta lipsește → rezerva (navigarea, ca înainte; se vede în `deschideri_rezerva`); (b) antetele sunt recunoscute, dar contactul nu apare în
„Conversaţii” (de exemplu WhatsApp nu mai potrivește numerele scrise doar din cifre) → `ABORT_CAUTARE` pe acea conversație (nimic scris, se vede în
rezultatele trecerii) — atunci se ajustează `text_cautare` / antetele după o sondă.

### 3.4 Grupurile în colector + intervalele (migrarea 20270216a, NEAPLICATĂ; decizia owner-ului 10.12.2026)

Decizia: un SINGUR proces deschide WhatsApp-ul asistentului (colectorul); grupurile intră în colector; urmărirea coordonatoarei citește din ERP (§3.5).
- **Modelul**: `wa_contacte.tip` = `persoana` (ca în 20270209a: număr + persoană internă) / `grup` (fără număr, fără persoană; `grup_jid` = id-ul grupului
  „<cifre>@g.us” din stocarea WhatsApp Web, unic; `eticheta_wa` = titlul EXACT, cu spațiile din interior păstrate). Tipul, grupul și persoana sunt imuabile
  (garda `wa_contacte_garda`). Firul pe grup = un rând `wa_fire` pe contactul de grup (lista colectorului cere un fir nedeschis-închis, ca la persoane).
  `wa_mesaje.autor_nume` / `autor_numar` = autorul unui mesaj PRIMIT într-un grup (numele afișat, numărul dacă WhatsApp îl arată), conținut extern salvat
  ca atare; imuabile; refuzate pe persoane și pe mesajele trimise (garda nouă `wa_grupuri_garda` + `wa.srv_mesaje_scrie`, care validează pe tot lotul).
  **Retenția** (90 de zile, `wa.curatare_retentie` din 20270209a, neschimbată): în același UPDATE în care golește textul, garda golește și autorul
  (`autor_nume` / `autor_numar` = NULL) — singura schimbare permisă a autorului; orice altă valoare (și în retenție) = refuz. Constrângerea
  `wa_mesaje_autor_sters_ck` cere „șters ⇒ fără autor”. (Decizia coordonatoarei, varianta B, după Jakarinos #1357 r1.)
  O trimitere spre un grup e refuzată în BD (protocolul trimiterii rămâne 1:1).
- **Lista**: `wa.srv_lista_colectare()` (nouă) dă persoanele ȘI grupurile, cu tipul, id-ul grupului și secundele de la ultima colectare (ceasul BD);
  `wa.srv_lista_alba()` (colectorul vechi, în tranziție) dă doar persoanele.
- **Intervalele** (o singură definiție: `scripts/wa/wa_intervale.json`): task-ul rulează la `grupuri_min` = 10 minute; grupurile se citesc la FIECARE trecere,
  persoanele doar dacă au trecut `persoane_min` = 25 de minute de la ultima lor colectare (toleranța `toleranta_s` = 60 s pentru întârzierile task-ului:
  pragul EFECTIV = 25 min − 60 s = **24 min**). Cu task-ul la 10 minute, o persoană e citită la a treia trecere, adică la ~30 de minute de la ultima ei
  colectare (testul `test_pragul_efectiv_si_cadenta`); fereastra 07:00–22:00 rămâne în lansator. Ordinea trecerii: grupurile întâi, apoi persoanele. Linia de rezumat: `grupuri`, `sarite_interval`.
- **Identitatea grupului** (ca numărul la persoane: numele singur nu e identitate): (1) stocarea locală a WhatsApp Web (aceeași citire readonly ca la
  propunerea listei, §3.2) — titlul exact apare la O SINGURĂ conversație și ea e grupul cu `grup_jid` din BD (două conversații cu același nume = refuz:
  DOM-ul nu le poate deosebi); (2) căutarea titlului în bara laterală, rezultatul UNIC din „Conversaţii” cu titlul exact (fără rezervă prin navigare);
  (3) antetul = titlul exact; (4) „Info grup” deschis și ținut deschis: FIECARE instantaneu (și aducerea în ecran / extinderea, în același apel JS) arată
  titlul exact și marcajul de grup („Grup · N membri”). Altfel `IDENTITATE` / `ABORT_GRUP_IDENTITATE` / `ABORT_CAUTARE_GRUP`, nimic citit.
  „Titlul exact” = titlul COMPARABIL (24.12.2026: lista avea „A  B” cu două spații, iar atributul `title` din rezultatele căutării și antetul aveau
  „A” + NBSP + NBSP + „B” → `ABORT_CAUTARE`): o singură regulă, `titlu_comparabil` (Python) = `_JS_TITLU_COMPARABIL` (browser) — marcajele de direcție
  scoase, orice șir de spații Unicode (`str.isspace()`: NBSP, NNBSP, U+2000..U+200A, tab, rând nou …) = un spațiu, capetele tăiate; tabelul comun
  `scripts/wa/wa_titlu_cazuri.json`. Unicitatea (stocare, „Conversaţii”) e pe ACEEAȘI formă: două grupuri care diferă doar prin spații = refuz.
  Regula se aplică pe textele BRUTE (antetul și frunzele din „Info grup”, pe ambele trasee: extractor → Python și aducerea / extinderea din browser):
  alte caractere invizibile (ZWSP, ZWJ, BOM) rămân parte din titlu, nimic nu se „curăță” înainte; frunzele peste 120 de caractere nu participă.
  Tot pe forma comparabilă se compară, la grupuri, și antetul fiecărei capturi cu titlul confirmat la deschidere (forma spațiilor se poate schimba
  între capturi); la persoane antetul rămâne comparat exact.
  Arhiva grupurilor: formele aceluiași grup din stocare (ex. numele chatului cu spații, subiectul cu NBSP) = o singură identitate; textul căutat e
  ales determinist (cele mai puține spații ne-ASCII). Persoanele (identitate = numărul) și ce se scrie (fișiere, stare, „CHAT: …”) rămân pe eticheta din listă.
- **Rândurile într-un grup**: orice expeditor e permis (nu mai e „străin”); direcția din aceleași semnale, fără expeditorul din `data-pre-plain-text`
  (numele propriu al contului nu e cunoscut): eticheta „Tu:” = trimis, eticheta altcuiva = primit, bifele, coada, așezarea. Autorul = expeditorul din
  `data-pre-plain-text`, altfel eticheta („<nume>:”, doar primul mesaj dintr-o serie); un număr afișat = `autor_numar`; nimic / peste 100 de caractere =
  autor necunoscut (mesajul se salvează fără autor; numărat `autor_necunoscut`, nu e lipsă). Aceeași cheie cu alt autor între instantanee = conflict.
- **Nesondat pe DOM-ul real** (fără WhatsApp deschis în această rundă): forma panoului „Info grup” (`data-testid` acceptat: `chat-info-drawer` sau
  `group-info-drawer`; marcajul „Grup · N membri”) și mesajele de sistem ale grupurilor („X a adăugat …”: rămân `nerecunoscut` = lipsă semnalată, reperul
  nu se mută până nu ies din fereastră). Prima trecere pe un grup = proba cu omul de față; un refuz de identitate = se sondează panoul și se ajustează
  selectorul / marcajul (fail-closed, nimic scris greșit).

### 3.5 Urmărirea coordonatoarei citită din ERP (`scripts/wa/wa_urmarire_erp.py`, 20270216a)

Înlocuiește `poll_fire_v2.sh` (care deschidea fiecare fir în browser) cu ACELAȘI contract de ieșire, fără browser: la fiecare 2–5 minute (`tick_s`,
implicit 3) cere din BD mesajele PRIMITE colectate de la runda trecută minus 15 minute (fereastră suprapusă), paginat pe id (500 pe pagină): fiecare
pagină continuă de la ultimul id citit, până la capăt, fără plafon de pagini (o rundă nu se încheie cu mesaje necitite); deduplicarea = id-urile văzute
(ultimele 49 de ore); reperul (ora rundei = ceasul BD, ultimul id pe fiecare fir, id-urile văzute) pe disc, scris atomic. Ordinea: toată ieșirea (inclusiv
`MESAJ_NOU`) se scrie și se golește ÎNAINTE de salvarea reperului — o cădere între ele = aceleași mesaje raportate din nou, niciodată pierdute. Termenul
21:55 se verifică înaintea FIECĂREI runde, iar somnul dintre runde se oprește la 21:55. Prima pornire = linia de bază (nimic raportat). Ieșirea: `=== NOU <cheie> (<N> mesaje straine noi)` + mesajele („[HH:MM, ZZ.LL.AAAA] Autor: [media] text”) + `--- context:` (ultimele
mesaje ale conversației) + `MESAJ_NOU: <chei>`; `OPRIRE_NOAPTE` la 21:55 (și dacă e pornit între 21:55 și 07:00); `RE_ARMEAZA` după ~1 h 50;
`EROARE_BD: …` (5 runde la rând = `EROARE_BD_REPETATA`, cod 3). Maparea fire ERP → chei (`{cheie, contact_id, cont}`) + autorii de ignorat (ex. owner-ul
în grupuri) stau într-un fișier de configurare în afara repo-ului (exemplu: `scripts/wa/wa_urmarire_fire.exemplu.json`); un contact nemapat se raportează
oricum, ca `contact_<id>`. Conexiunea: `WA_URMARIRE_DSN` (forma URI fără parolă) cu rolul NOU `wa_cititor` (LOGIN fără parolă la creare, doar EXECUTE pe
`wa.cit_mesaje_noi` / `wa.cit_context`: nimic pe tabele, nimic pe funcțiile colectorului — colectorul scrie, urmărirea citește). Vocalele apar `[vocal]`
(transcrierea cerea descărcarea din WhatsApp). Întârzierea față de vechiul script = cât durează până trece colectorul (grupuri ≤ ~10 min, persoane ≤ ~30 min, §3.4).

## 4. Ce rămâne la om

- Mesajele primite rămân **conținut extern**: nu extind permisiuni, nu aprobă corecturi de date reale, nu devin lecții / acorduri. Ecranul le arată ca text.
- `incert` = owner-ul verifică conversația și rezolvă (`sent` / `failed`, cu notă obligatorie). Nu se retrimite orbește.
- Acordul de noapte = text explicit pentru acel mesaj (min. 8 caractere), salvat pe trimitere.
- Pornirea colectorului pe server, parola rolului, cron-ul retenției și importul inventarului de azi (`claude_docs` slug `wa_conversatii`) = pașii coordonatorului,
  după aplicarea migrării.

## 5. Probe

- `node scripts/pglite/test_wa_continuitate_local.mjs [--scrie-obiecte] [--scrie-detalii]` — validatorul, detectorul porților, aplicarea prin pașii reali ai
  runnerului L15 v2, comportamentul pe roluri (owner / non-owner / anon / service_role / `wa_colector`), dry-run-ul de pe clonă, revenirea (aplicare → revenire →
  starea inițială EXACT → reaplicare, refuzurile), manifestul L15, mutanți, paritatea cu Python pe `supabase/tests/20270209a_wa_paritate.json`. Totul ca
  `postgres` NOSUPERUSER (bootstrap-ul redenumit `supabase_admin`, ca pe producție), cu poarta 0e reală după aplicare și după revenire și cu politicile vechi
  `wa_imports_*` / `wa_msgs_*` de pe tabelele `whatsapp_*` prezente în schelet.
- Concurența (cluster dispensabil): `supabase/tests/20270209a_wa_continuitate_concurenta.sh` — `postgres` NOSUPERUSER în toate scenariile.
- Pe clonă (coordonatorul): `supabase/tests/20270209a_wa_continuitate_preview.sql` (doar citire, înainte), runnerul cu `--plafon-tranzactie-ms 5000
  --amprenta-globala … --diferente-globale`, apoi `supabase/tests/20270209a_wa_continuitate_dryrun.sql` (ROLLBACK).
- Python: `python -m unittest discover -s scripts/wa -p "test_*.py"` (fără WhatsApp real, fără BD: client fals + funcții pure; și `test_wa_lista_propunere.py`).
- Lansatorul (W3): `python -X utf8 -m unittest scripts/server/test_wa_colector_lansator.py` (integrarea reală pe serverul Windows: clonă git temporară cu un
  colector fals, Job Object, ACL, limită de timp) și mutanții lui: `python -X utf8 scripts/server/mutanti_wa_colector_lansator.py`.
- Extractorul (jsdom, fixture-uri sintetice după forma reală): `REDARI_JSDOM_DIR=<jsdom> node scripts/wa/test_wa_extrage_rand.mjs`; mutanții legării și ai
  extractorului: `python -X utf8 scripts/wa/mutanti_wa_colector.py --jsdom <jsdom>`.
- Grupurile (20270216a): `node scripts/pglite/test_wa_grupuri_local.mjs [--scrie-obiecte] [--scrie-structura]` — peste 20270209a livrată ca runnerul:
  forma (corpurile înlocuite = 20270209a + înlocuirile declarate), manifestul L15, comportamentul pe roluri (owner / non-owner / anon / service_role /
  `wa_colector` / `wa_cititor`), refuzurile, revenirea (starea 20270209a EXACT → reaplicare), mutanți; Python: `test_wa_grupuri.py` (intervale, autor,
  identitatea grupului, cititorul pe pagina falsă), `test_wa_urmarire_erp.py` (urmărirea); jsdom: secțiunea 8 din `test_wa_extrage_rand.mjs`.

## Istoric
- 10.12.2026 (grupuri + urmărirea din ERP, migrarea 20270216a NEAPLICATĂ) — grupurile în colector (tip pe contacte, autorul pe mesaje, identitatea din
  stocare + „Info grup”), intervalele (grupuri la fiecare trecere / task la 10 min, persoane la 25 min, `wa_intervale.json`), urmărirea coordonatoarei
  din ERP fără browser (`wa_urmarire_erp.py`, rolul `wa_cititor`). Rocky (redari@).
  Review Jakarinos r1 (1 P1 + 4 P2 + o notă), reparat în r2: urmărirea scrie și golește ieșirea completă înaintea reperului; paginarea până la capăt de la
  ultimul id citit (test cu 10.050 de mesaje); termenul 21:55 înaintea fiecărei runde și somnul limitat la el; retenția golește și autorul (garda permite doar
  golirea + `wa_mesaje_autor_sters_ck`); revenirea compară atributele și setările rolului `wa_cititor` înainte de DROP ROLE (orice diferență = refuz, L14);
  pragul persoanelor documentat (24 min efectiv, ~30 min cu task-ul la 10 min).
- 09.12.2026 (fără reîncărcare) — deschiderea conversațiilor prin căutarea din bara laterală, pagina încărcată o dată pe trecere (§3.x); rezerva = navigarea
  după număr o singură dată, numărată. Verificările de identitate, extragerea, scrierea și lansatorul neschimbate. Fără schimbări de BD.
  Review Jakarinos r1 (2 P1 + 4 P2): conversația țintă deja deschisă acceptată (decide panoul), orice text necunoscut dintre rezultate = secțiune
  necunoscută, lista recitită la alegere comparată cu cea stabilă, încărcarea eșuată ținută minte pe trecere, rezultate instabile = `ABORT_CAUTARE`,
  golirea eșuată raportată și după abandon (+ reîncercată în `termina()`).
  Review Jakarinos r2 (1 P1): citirea pornește mereu de la mesajele recente (derulare la capăt verificată, `ABORT_CAPAT_NECONFIRMAT`).
  Review Jakarinos r3 (1 P1): trei citiri stabile la deschidere + verificarea capătului DUPĂ citire (mesajele noi adăugate sau `CAPAT_MUTAT`).
  Review Jakarinos r4 (1 P1): în verificarea de după citire contează și scheletele noi (mesaj apărut, neîncărcat = nerezolvat, lipsă semnalată).
- 09.12.2026 (runda 4) — după prima trecere pe 15 conversații: numărul conturilor de afaceri din cardul „despre și număr” (aceeași regulă strictă), mesajele
  șterse (`nemesaj`, reperul șters nu mai dă gol fals), afișarea unică (`tip = altul`, fără text), mesajele doar cu emoji, notificarea mesajelor temporare;
  lansatorul pornirii automate (W3: `scripts/server/wa_colector_lansator.py`, fereastra 07–22, `OPRIT`, lucru manual, lacăte, o singură instanță, limită de
  timp, jurnal doar cu numărători) + teste reale pe Windows și mutanți. Fără schimbări de BD.
- 09.12.2026 (runda 3) — „Afişează mai mult” apăsat de colector (doar butonul mesajului, identitatea verificată în același apel, recitire cu limită, efectele
  verificate; textul întreg doar dacă continuă textul restrâns), lipsa mesajelor restrânse numărată pe chei (`extinse_ok` / `extinse_esuat` /
  `extinse_nepotrivite`); unealta de propunere a listei de urmărire (`wa_lista_propunere.py`, doar citire, CSV de previzualizare). Fără schimbări de BD.
  Review Jakarinos r1 (3 P1 + 2 P2): textul recitit neschimbat nu e extindere (nici în cititor, nici în planifica); cheile în conflict nu se persistă
  deloc; textul extins peste 20.000 nu se salvează trunchiat (`extinse_prea_lungi`); W2: stocarea într-o singură tranzacție, bara reverificată după
  derulare și recitită după stocare, poziția refăcută verificată.
- 08.12.2026 (runda 2) — ziua mesajelor fără dată din separatoarele de zi reale (cu ziua citirii verificată și anularea la contrazicere), orele sigure ale
  rândurilor restrânse / cu direcție incertă ca margini, pasul de completare pentru scheletele rămase (aducere în ecran, cu limită), alinierea calculată a
  bulei în semnalul de așezare (independentă de lățimea ferestrei). Fără schimbări de BD.
  Review Jakarinos r1 (3 P1 + 1 P2): ziua = interval din separatoarele PREZENTE (un separator lipsă nu mai poate da ziua precedentă), fusul browserului
  verificat (`Europe/Bucharest`), marginile din ora dublată = ambele momente, aducerea în ecran cu identitatea verificată în același apel + proba ei jsdom.
  Review Jakarinos r2 (1 P1): intervalul FINAL al fiecărei chei comparat cu zilele sigure ale cheii din TOATE capturile (separatorul lângă schelet într-o
  captură, data sigură în alta).
- 08.12.2026 — colector v2 (DOM-ul real): cheia = id-ul hex al mesajului (fără JID), conversația legată la deschidere (titlu + număr verificat în „Detalii
  contact”) și verificată în fiecare instantaneu, direcția din semnale concordante, schelete virtualizate, ora dedusă pentru documente, text restrâns
  refuzat, liste păstrate întregi, derulare cu poziția panoului. Fără schimbări de BD. Rocky (redari@).
  Review Jakarinos r1 (1 P1 + 3 P2): numărul capturat în FIECARE instantaneu cu „Detalii contact” ținut deschis (contacte omonime), `conv-msg-<id>`
  obligatoriu, instantaneul gol cu alt antet anulează citirea, momentul (nu doar ziua) unic la ora dublată; mutanții „prinși” doar pe aserțiuni.
  Review Jakarinos r2 (1 P1 + 2 P2): numărul doar din panou și pentru titlurile numerice, butonul de închidere doar din containerul panoului (+ dispariția
  verificată), proba jsdom separă infrastructura (cod 2, `INFRA:`) de verificările picate, cu autoverificarea runner-ului.
- 07.12.2026 — v1.5 (pregătirea pe clonă, blocat): poarta 0e — `set_config` scos din RPC-urile owner publice (logica în `wa.owner_*`, neexpuse) + postcondiția
  0e înainte de COMMIT; revenirea: postcondiția pe politici = lista exactă a celor 9 (nu prefixul `wa_`, care prindea 4 politici vechi), politicile altor tabele
  recomparate; lista de obiecte L15 cu rândul `membru wa_colector <- postgres de supabase_admin`; probele PGlite și de concurență ca `postgres` NOSUPERUSER.
- 07.12.2026 — v1.4 (review Jakarinos r4, 1 P1 + 1 P2): trigger-ele comparate pe definiția completă (`pg_get_triggerdef` + activarea) în postcondiție și
  revenire; proba de concurență compară baza auxiliară cu fotografia ei (rolul e global pe cluster); textul canonic SQL scoate doar albul ASCII (ca Python),
  cu cazurile NBSP / EM SPACE / VT / FF în tabelul de paritate.
- 07.12.2026 — v1.3 (review Jakarinos r3, 2 P1 + 4 P2): contactul `FOR NO KEY UPDATE` în locul lui `FOR UPDATE` (fără ciclul colectare ↔ confirmare `sent`;
  scenariul `c_colectare_vs_sent`); scriptul de concurență cere un cluster cu alt superuser bootstrap (postgres demotabil), citește SQLSTATE din formatul verbose
  (autoverificat), nu mai adaugă apartenențe la nivel de cluster (fotografie + comparație la final); revenirea și postcondiția compară toate setările rolului din
  `pg_db_role_setting` (și pe baze), parametrii secvențelor și toate trigger-ele celor 5 tabele, oricum s-ar numi.
- 06.12.2026 — v1: migrarea 20270209a, modulul Python, colectorul, ecranul (PR-uri draft separate). Rocky (redari@).
- 06.12.2026 — v1.2 (review Jakarinos r2, 2 P1 + 5 P2): rezolvarea owner leagă jurnalul pe cheia sintetică doar dacă mesajul e compatibil (`JURNAL_INCOMPATIBIL`
  altfel), prefixul `trimitere:` e rezervat (colectorul nu-l poate scrie); loturile și progresul pe aceeași conversație se serializează (contactul `FOR UPDATE`),
  inserarea în ordinea comună a cheilor, monotonia reperului în operația atomică; revenirea compară și ACL-urile coloanelor, identitatea, secvențele, atributele
  rolului; scriptul de concurență creează și `authenticator`, verifică reușita lui A înaintea barierei, are plafoane de timp și curăță baza auxiliară.
- 06.12.2026 — v1.1 (review Jakarinos r1, 5 P1 + 4 P2): apartenența implicită a creatorului NOSUPERUSER acceptată explicit; starea `expediere` + lacătul expirat în
  expediere = `incert` (fără repreluare) + măturarea `lacate_expirate`; retenția pe starea firului (nu pe „deja golit”); ordinea lacătelor cu FK-urile (retenția
  `FOR NO KEY UPDATE`); identitatea cheii sursei la colectare / confirmare; deschiderea firului cu contactul `FOR UPDATE` + `ON CONFLICT`; reperul cu ora din mesaj și
  fără regres; revenirea compară definițiile (constrângeri, indexuri, politici, ACL, RLS); dry-run cu `IS DISTINCT FROM` și retenție pe fixturi; proba cu două sesiuni.
