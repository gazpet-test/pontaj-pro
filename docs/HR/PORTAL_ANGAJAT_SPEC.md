# Portal angajat — specificație (etapa 1 de analiză, fără cod)

Data: 19.12.2026 · Autor: sesiunea „Portal angajat — 18.12.2026” · Stare: **PROIECT v6** (19.12, după deciziile lui Răzvan: **Pontajul meu SCOS** · **șeful la concediu = managerul de proiect** · **login = B**). Jakarinos r1–r4 pe v1–v4 (8 P1 închise, 1 P1 de formulare corectat în v5); runda pe delta v6: NO-GO (3 P1 + 2 P2), integrate în v6.1; runda pe v6.1: NO-GO (2 P1 + 2 P2), integrate în v6.2; runda pe v6.2: NO-GO (2 P1 + 1 P2), integrate în v6.3; runda pe v6.3: NO-GO (1 P1 + 1 P2), integrate în v6.4; runda pe v6.4: NO-GO (1 P1 + 1 P2), integrate în v6.5; runda pe v6.5: 1 P1 de delimitare a operațiilor, integrat în v6.6; runda pe v6.6: 1 P1 (CAS la reasignare), integrat în v6.7; runda pe v6.7: 1 P1 (A→B→A), integrat în v6.8; runda pe v6.8: 2 P1 de contract (versiunea în citire / apel și în lista coloanelor MP), integrate în v6.9. Gemini indisponibil, Copilot neînceput. Marcaj **neconfirmat** = recomandare implicită, Răzvan n-a răspuns încă.
Nimic din document nu se aplică fără „da”. Fără date personale în repo (public): doar cifre agregate.

## 0. Nu pornim de la zero

Cererea lui Răzvan (18.12) se suprapune cu un proiect deja început: **Portal angajat mobil** (`docs/portal_angajat/`, plan r1–r7, E1-1a/1b).

| Ce există (verificat pe prod, 19.12) | Unde |
|---|---|
| Rol Postgres `teren` fără drepturi pe tabele + hook de token; conturi „teren” (3 azi) și tabelele `conturi_tip`, `conturi_teren`, `portal_provisioning` (0 rânduri) | migrările `20261118a`, `20261119a` (aplicate) |
| Ciclul de viață al conturilor ERP: legare automată cont↔fișă, închidere la încetarea contractului (coadă + cron), fost angajat ca extern | `docs/CONTURI_CICLU_VIATA.md`, `20260929c/d/e` |
| Concediu mobil public `/co?t=TOKEN` (token fix, fără expirare; 2 cereri de pe mobil din 1103) | `ConcediuMobilPage.jsx`, edge `concediu-mobil` |
| Stări cerere: `depusa → aprobata_mp → aprobata` (+ `respinsa`, `anulata`), rute șef în `hr_concediu_rute` (12 rânduri), sold `v_hr_sold_co` (drept − zile CO din pontaj), manager de proiect pe `executie_proiecte.mp_employee_id` | `hr_cereri_concediu` |
| Pontaj pe zi: `pontaj_records` (`date`, `site_id`, `diurna`, `norma`, `check_in/out`) | — |
| Corecturi de pontaj: tichet HR cu `metadata.corectura_pontaj`, decizie owner (regula Marilena: lună închisă → tichet aprobat până pe 12) | `TichetCorecturaPontaj.jsx`, `lib/tichetCorectura.js` |
| Aplicație mobilă `/m` (Probe teren) deschisă pe rolul `teren` | `AppMobilManageri.jsx` |

**Concluzie:** nu construim un al doilea sistem. Portalul = o vedere restrânsă a contului „teren” (decizia r4, 27.10, validată de Copilot), cu **două ecrane noi: Concediu și Observații (mesaj liber)**, și o nouă metodă de login. **„Pontajul meu” a fost scos (Răzvan, 19.12)**: angajatul nu-și vede pontajul în portal (nici zile, nici șantier, nici diurnă). Nou față de plan: observațiile, aprobarea de către managerul de proiect, conturile automate.

Cifre (19.12): 127 angajați activi, 29 cu profil ERP, **98 fără cont**; telefon completat la toți cei 127 (calitatea numerelor, nevalidată); email gol la 125.

## 1. Cerința → cum se acoperă

| Cerința lui Răzvan | Acoperire |
|---|---|
| Fiecare angajat are cont | Cont „teren” (rol `teren`), creat automat (§6). Cei 29 cu cont ERP: **în etapa 1 nu sunt acoperiți** (un om = un singur cont, r4; calea `authenticated` cere o autorizare separată — D6) |
| Utilizator = numele | Identificator afișat = nume normalizat (§5); emailul Auth e cel calculat de fluxul existent (`prenume.nume@teren.gazpet.ro`, sufix numeric la coliziuni), rezervat în `portal_provisioning` [Jak r2 P1-3] |
| Parola = telefon | **Nu ca parolă permanentă** — vezi §5 (variante A/B/C) |
| Zile concediu rămase / efectuate | Ecran „Concediu” (§3.1) |
| Cerere de concediu proprie | Angajat → **managerul de proiect** al proiectului pe care e pontat în ziua depunerii → HR (§4.1) |
| ~~Zilele pontate + șantierul~~ | **SCOS** (decizia lui Răzvan, 19.12): angajatul nu vede pontajul în portal |
| Observații: pontaj greșit, zi nepontată, diurnă lipsă | Ecran „Observații” = **doar mesaj liber** (§3.3, flux §4.2); **neconfirmat** dacă mai vrea Observații deloc (D11) |
| Cont creat singur la angajat nou | §6.1: propunere automată + un clic HR (v1); creare complet automată doar cu schimbarea RPC-ului (D10) |
| Cont suspendat la contract închis | §6.2 (reutilizează `fn_teren_eligibil` + coada de închidere) |

## 2. Principii de drepturi

1. Angajatul vede **doar datele lui**: funcții `fn_portal_*` `SECURITY DEFINER` (`search_path = public, pg_temp`), `EXECUTE` doar rolului `teren`; identitatea vine din `auth.uid()` → `conturi_teren.employee_id`, niciodată dintr-un parametru. Fără politici noi `TO teren` pe tabele: rolul `teren` continuă să aibă **zero granturi pe tabele** (în prod, 290 de tabele au SELECT larg pentru `authenticated`, deci un cont `authenticated` simplu ar vedea CNP/IBAN).
2. **Date excluse din portal:** pontajul propriu (decizia 19.12: zile, șantier, diurnă — nimic din pontaj nu se afișează; **două excepții, neconfirmate la Răzvan — D12**: numărul agregat de zile CO efectuate din `v_hr_sold_co` (§3.1) și textul liber al răspunsului HR (§4.1)), salariu, sume de diurnă, CNP, IBAN, adresă, observații HR private, semnături, date despre alți angajați. Serverul **folosește** pontajul intern (doar la rutarea cererii de concediu, §4.1), fără să-l întoarcă angajatului.
3. Conturile noi **nu primesc** `user_module_access` și niciun modul ERP. Drepturi suplimentare (ex. Probe teren) doar cu „da” explicit al lui Răzvan, per modul.
4. Cont inactiv sau fișă încheiată → `fn_teren_eligibil()` fals → hook-ul refuză tokenul și funcțiile refuză la fiecare apel (verificare la apel, nu doar la login).
5. Poarta de 15 minute (r4/r5): `fn_portal_sesiune_valida()` verifică `auth.uid()` + `session_id` din JWT + rând nerevocat în `portal_sesiuni` cu TTL **absolut** (fără prelungire la refresh) + versiunea de sesiune (login nou o incrementează prin CAS și invalidează atomic cele vechi) + eligibilitatea; e apelată de **fiecare** funcție a portalului. Testul decisiv: după minutul 15, un refresh Auth reușit nu deschide nimic. [Jak r1 P2]
6. **Fiecare țintă referită e verificată față de angajatul derivat** [Jak r1 P1-3]: niciun RPC nu primește `employee_id`; un id de observație / poză trimis de client se verifică să aparțină angajatului din sesiune. Funcțiile întorc **liste explicite de coloane** (fără `SELECT *`, fără jsonb liber); răspunsul HR la o observație e **text**, fără „înainte / după” și fără câmpuri de pontaj. Poza: bucket privat, cale `observatii/<employee_id>/<uuid>`, JPEG ≤ 1600 px / 2 MB, citire doar prin funcție care verifică proprietarul; ștergere odată cu observația (12 luni).
7. **Calea conturilor ERP (29)** [Jak r1 P1-4]: nu se presupune că limitarea ecranului repară accesul API larg al unui cont `authenticated`. Dacă D6 = „da”, se definește o cale separată (funcții `fn_portal_*_erp` pentru `authenticated`, cu legătura `profiles.employee_id` ↔ fișă verificată server-side, doar legături neambigue și eligibile; teste: legat / nelegat / ambiguu / revocat). Nu se transformă conturile ERP în `teren`.

## 3. Ecrane (mobile-first, RO implicit)

### 3.1 Concediu
- Cererea afișează și **cui ajunge** (rolul „manager de proiect” + numele, sau „HR”). Sold: **drept anual**, **efectuate** (doar **numărul de zile CO** din `v_hr_sold_co`, agregat — singura derivată din pontaj permisă în portal, nu se afișează zile, șantier sau diurnă), **în curs** (cereri `depusa/aprobata_mp` încă nepontate), **rămas**. Sursa: `v_hr_sold_co` + cererile proprii, printr-o funcție nouă `fn_portal_concediu_sold()`.
- Istoric propriu (perioadă, zile lucrătoare, stare, aprobatorul curent). Anulare cât e `depusa`.
- Cerere nouă: calendar, zilele lucrătoare le calculează serverul (`fn_zile_lucratoare`), avertisment la depășire, refuz la suprapunere și la interval peste ani (2 cereri).

### 3.2 ~~Pontajul meu~~ — SCOS
Decizia lui Răzvan (19.12): angajatul nu își vede pontajul în portal. Nu există ecran, funcție `fn_portal_pontaj_meu` sau coloană de pontaj în vreun răspuns. Dacă ulterior se reia, se reface review-ul de drepturi (pontajul include șantier și diurnă).

### 3.3 Observații (mesaj liber)
- Fără afișarea pontajului: angajatul alege singur **data** (calendar, doar zile din ultimele 62), **tipul** (`pontaj_gresit`, `zi_nepontata`, `diurna_lipsa`, `santier_gresit`, `alta`) și scrie **textul** (max 500 caractere), opțional o poză. Nimic nu e preumplut din pontaj.
- Listă proprie cu stare `trimisa → preluata → rezolvata / respinsa` și răspunsul HR (text).
- **Întrebare deschisă (D11):** fără să vadă pontajul, angajatul raportează „din memorie”, iar HR verifică totul în ERP. Mai vrea Răzvan Observații deloc? Dacă nu, etapa 1 = doar Concediu.

## 4. Fluxuri

### 4.1 Cerere de concediu — șeful = managerul de proiect (decizia 19.12)
Angajat → `fn_portal_concediu_depune` (lock pe angajat, idempotență, `an = an(data_start)`) → **managerul de proiect (MP)** → HR (`aprobata`). Mașina de stări rămâne în BD (trigger): `depusa → aprobata_mp` doar de aprobatorul cererii, `aprobata_mp → aprobata` doar de HR, nimeni nu își aprobă propria cerere. `hr_concediu_rute` **nu mai e folosit** pentru aceste cereri.

**Cum se determină MP din date** (server, în aceeași tranzacție cu depunerea, cu `employees` / pontaj citite sub lock):
1. Ziua de referință D = **ziua depunerii** (Europe/Bucharest).
2. `pontaj_records` (angajat, D) → `site_id` → `sites.proiect_id` → `executie_proiecte.mp_employee_id` (proiect activ) → profilul MP (`profiles.employee_id`) = `aprobator_id` al cererii. Aprobatorul se **îngheață la depunere** (nu se schimbă dacă omul e mutat ulterior); reasignarea o face doar HR, cu motiv, în jurnal.
3. Fapte din date (19.12): 32 proiecte active, **21 cu MP**, 5 MP distincți, **toți 5 au profil ERP**; 28 șantiere active, 25 legate de proiect; în ultimele 30 de zile **109 din 129** angajați pontați au fost pe un șantier cu proiect cu MP (84%), 0 rânduri fără `site_id`.

**Cazuri fără MP determinabil** (decizie D4, cu A/B):
| Caz | **A (recomandat)** | B |
|---|---|---|
| Nepontat în ziua D (weekend, zi liberă, pontajul încă nefăcut) | **ultimul pontaj al angajatului din ultimele 14 zile** (cu `site_id`) | merge direct la HR |
| Mai mulți MP în aceeași zi (șantiere diferite) | pontajul cu cele mai multe ore; la egalitate → HR | HR |
| Șantier fără proiect sau proiect fără MP (11 din 32 active) | cererea merge la **HR cu motivul „fără MP”**; HR alege MP sau o aprobă direct, cu motiv jurnalizat | refuz cu mesaj „cere-i lui HR”, fără depunere |
| MP inactiv / încetat / chiar angajatul (el însuși MP) | HR | HR |
| Niciun pontaj în 14 zile | HR | HR |

Motivul rutării (`mp_din_pontaj`, `mp_ultimul_pontaj`, `hr_fara_mp`, `hr_fara_pontaj`, `hr_ambiguu`, `hr_mp_indisponibil`) se salvează pe cerere. În A niciun caz nu blochează depunerea.

**Unde aprobă MP:** cei 5 MP au deja cont ERP (nu cont teren), deci aprobarea nu poate trece prin portalul „teren” (calea ERP e D6). Propunere: un tab „Concedii de aprobat” în ERP, vizibil doar dacă utilizatorul e aprobator desemnat (predicatul de date de mai jos), **fără acces la modulul HR și fără cheie nouă în `user_module_access`**. Alternativ (B): HR apasă pentru MP — nerecomandat.

**Contractul rutării (v6.1, Jak v6 P1/P2)**
- **Rutarea folosește un instantaneu, acceptat explicit** [Jak v6.1 P1-1]: rutarea e un **indiciu**, nu o frontieră de securitate; autorizarea se re-verifică la fiecare aprobare (mai jos). Ordine de lock la depunere: persoană → `employees` → `sites` → `executie_proiecte` → `profiles` MP, rândurile folosite luate `FOR SHARE` și **revalidate imediat înainte de INSERT**, în aceeași tranzacție; apoi `aprobator_id` e înghețat. **Ce se serializează și ce nu:** un `UPDATE` pe rândurile `sites` / `executie_proiecte` / `profiles` folosite așteaptă până la commit-ul depunerii (sau depunerea așteaptă dacă ele sunt deja modificate), deci legătura șantier–proiect și MP-ul **nu pot** schimba rezultatul între revalidare și INSERT. **Nu se serializează** doar inserțiile / modificările concurente de pontaj (mulțimea de rânduri, fără lock de predicat; ar cere lock-uri pe `pontaj_records`, scris de multe fluxuri): intercalările posibile sunt (i) pontajul apare după citire → rutare pe ziua / șantierul anterior, (ii) pontajul dispare → rutare pe ultimul rămas. **Risc acceptat explicit (neconfirmat la Răzvan, D13):** MP-ul ales din instantaneu poate **citi cererea** (nume, perioadă, zile) până la reasignarea de către HR, chiar dacă atribuirea devine depășită; nu vede pontajul. Pentru fiecare intercalare testul verifică rezultatul efectiv: MP-ul înghețat, motivul salvat **și cine poate citi cererea** înainte și după reasignare. Testele verifică **rezultatul efectiv** (MP-ul înghețat și motivul), în două sesiuni: pontaj inserat / modificat, proiect și MP schimbate, profil dezactivat în timpul depunerii.
- **Reguli deterministe** pentru D4-A [Jak v6.1 P2]: fereastra = ultimele 14 zile calendaristice incluzând D, citită descrescător. Un rând valid are `site_id`; ore `NULL`, invalide **sau negative → 0**. Se ia ziua cea mai recentă cu un rând valid, iar în zi rândul cu cele mai multe ore. **Egalitate (aceeași zi, aceleași ore) — o singură regulă:** fiecare rând egal primește un rezultat din {`MP(x)` = profil MP unic și eligibil x · `FARA_MP` = șantier fără proiect, proiect inactiv sau fără MP · `INDISPONIBIL` = MP cu profil lipsă, multiplu, dezactivat sau neeligibil}. Dacă **toate** rezultatele sunt identice (același `MP(x)`, chiar dacă proiectele diferă, sau toate `FARA_MP`, sau toate `INDISPONIBIL`) → acel rezultat (`MP(x)` / `hr_fara_mp` / `hr_mp_indisponibil`). **Motivul se alege separat de rezultat:** pentru `MP(x)`, `mp_din_pontaj` dacă ziua aleasă e D, `mp_ultimul_pontaj` dacă e o zi anterioară (și în caz de egalitate); **orice altceva** (alt `MP(y)`, sau amestec de tipuri) → `hr_ambiguu`. Exemple: două rânduri egale, unul fără proiect și unul cu proiect fără MP → ambele `FARA_MP` → `hr_fara_mp`; unul fără proiect și unul cu `MP(x)` → `hr_ambiguu`; `MP(x)` și `INDISPONIBIL` → `hr_ambiguu`. Fără egalitate, rezultatul rândului ales: șantier fără proiect sau proiect inactiv / fără MP → `hr_fara_mp`; profil MP lipsă, multiplu, dezactivat sau neeligibil → `hr_mp_indisponibil`; niciun rând valid în 14 zile → `hr_fara_pontaj`. O **eroare tehnică** (excepție, timeout) NU e „fără date”: depunerea eșuează cu mesaj, **fără rutare de rezervă** spre HR. Exemple: (zi D, 8 h, MP-A) → `mp_din_pontaj` MP-A · (nepontat în D, ieri 8 h, MP-A) → `mp_ultimul_pontaj` · (D: 8 h MP-A și 8 h MP-B) → `hr_ambiguu` · (D: 8 h MP-A și 8 h alt șantier al MP-A) → MP-A · (D: 8 h fără proiect și 8 h MP-A) → `hr_ambiguu` · (D: 0 h pe MP-A, 0 h pe MP-B) → `hr_ambiguu` · (nepontat în D, ieri două rânduri egale, ambele MP-A) → MP-A, motiv `mp_ultimul_pontaj`.
- **Calea HR** (dacă `aprobator_id` e un profil HR explicit): HR execută **separat** cele două tranziții — `depusa → aprobata_mp` (semnează `semnat_mp_de`, **motiv obligatoriu**, jurnalizat, planul r3 Q9) și apoi `aprobata_mp → aprobata` (`semnat_hr_de`). **Nimeni nu aprobă propria cerere la niciun pas**, inclusiv HR și la reasignare; cererea unui angajat HR merge la owner. Reasignarea validează aceleași condiții, e atomică și jurnalizată (cine, motiv, vechi → nou).
- **Mașina de stări:** planul r3 o cere în BD, dar în migrările din repo **nu există** încă un trigger de stare pentru `hr_cereri_concediu`; definiția efectivă din producție se verifică înainte de orice schimbare (nu se presupune). Orice trigger / RPC nou = aprobare Răzvan.
- **Contractul aprobatorului MP:** profil ERP **unic** (`profiles.employee_id` → exact un profil), eligibil (fișa activă, cont neînchis, `fn_identitate_revocata` fals) la depunere **și** la acțiune; la „Aprobă / Respinge” server-side: `auth.uid()` = `aprobator_id` înghețat, ≠ solicitantul, starea prin CAS (`status = 'depusa'`). **Limitele scrierii MP** [Jak v6.1 P1-2]: MP **nu are** `UPDATE` / `DELETE` direct pe `hr_cereri_concediu` (niciun grant, nicio politică de scriere); citește **numai printr-un RPC de citire** `fn_concediu_mp_lista()` (`SECURITY DEFINER`, listă explicită de coloane, filtrat pe `aprobator_id` = `auth.uid()`), **nu** printr-un view `security_invoker` (acesta ar presupune drept direct de SELECT pe tabel). Aprobarea / respingerea trece **numai** printr-un RPC `SECURITY DEFINER` (`fn_concediu_mp_decide(cerere, decizie, motiv)`) care verifică identitatea, eligibilitatea, `aprobator_id` înghețat, ≠ solicitant și CAS pe stare, și schimbă **doar** `status`, `semnat_mp_de/la`, `motiv_respingere` **și `versiune`**, aceasta din urmă administrată exclusiv de server (incrementată atomic la fiecare decizie sau reasignare, excepție explicită de la lista coloanelor modificabile; clientul nu o poate seta, iar triggerul `BEFORE UPDATE` refuză orice valoare care nu e `OLD.versiune + 1`). Un trigger `BEFORE UPDATE` pe `OLD` / `NEW` fixează coloanele imutabile (`employee_id`, `an`, `data_start/sfarsit`, `nr_zile_lucratoare`, `aprobator_id` în afara reasignării) și permite fiecare tranziție doar actorului ei (MP: `depusa → aprobata_mp / respinsa`; HR: `aprobata_mp → aprobata / respinsa` și, cu motiv, pasul MP; angajatul: `depusa → anulata`). **Reasignarea** (MP → HR sau alt MP) e RPC doar pentru HR / owner; la reasignare MP-ul vechi nu mai primește cererea din `fn_concediu_mp_lista()`. **PRECONDIȚIE verificată în producție (19.12)** [Jak v6.2 P1-2]: pe `hr_cereri_concediu` există azi politicile `hr_cereri_sel` (SELECT, `authenticated`, `auth.uid() IS NOT NULL`), `hr_cereri_upd` (UPDATE, același predicat) și `hr_cereri_ins` (INSERT, `authenticated`). Adică **orice cont ERP autentificat poate citi și modifica orice cerere de concediu**, inclusiv `status` și semnături, prin PostgREST. Cât timp aceste politici rămân, **nicio limită pentru MP nu are efect** (nici citirea, nici scrierea) și o aprobare poate fi ocolită. De aceea, înaintea pilotului: restrângerea lor la HR / owner + RPC-urile de mai sus (și `TabConcedii` din HR.jsx trece pe RPC-urile HR de mai jos — modificare în `HR.jsx`, deci cerere explicită), ca **reparație separată pe lista expunerilor existente (§1 din planul r3), cu „da” explicit al lui Răzvan, probă pe clonă (apply + rollback + reapply) și review** — D13. Până atunci, aprobarea de către MP nu se pune în producție. **Drepturile HR / owner** [Jak v6.3 P1]: citire directă (politică `SELECT` restrânsă la owner / HR, nu `auth.uid() IS NOT NULL`) sau prin `fn_concediu_hr_lista()` — alege implementarea, dar fără citire pentru restul conturilor ERP; **`UPDATE` / `DELETE` directe sunt refuzate tuturor, inclusiv HR / owner**; scrierile HR trec prin RPC-uri proprii: `fn_concediu_hr_decide(cerere, pas, motiv)` (pasul MP cu motiv obligatoriu, apoi pasul HR; două semnături separate), `fn_concediu_hr_reasigneaza(cerere, aprobator, motiv)`, `fn_concediu_hr_creeaza(...)` pentru cereri introduse de HR (`INSERT` direct refuzat; angajatul depune prin `fn_portal_concediu_depune`). **Predicat unic de autorizare** [Jak v6.4 P1] (același în toate RPC-urile, citire, decizie, reasignare, creare): **Baza dreptului (comună):** RPC-urile HR cer `auth.uid()` **owner** SAU `user_module_access` pe `hr` / `hr.*` (**dreptul existent; nicio cheie nouă**); RPC-urile MP cer `auth.uid()` = `aprobator_id` înghețat al cererii (drept **de date**, nu de modul), profil unic și eligibil. **Condițiile per operație** (nu toate se aplică tuturor):
| Operație | Baza dreptului | ≠ solicitantul | CAS pe stare | Jurnal |
|---|---|---|---|---|
| Listare (HR: `fn_concediu_hr_lista`; MP: `fn_concediu_mp_lista`) | da | nu se aplică (doar citire; MP vede doar cererile atribuite lui) | nu | nu |
| Creare de HR (`fn_concediu_hr_creeaza`) | da (HR) | **da**: HR nu creează cerere pentru sine; pentru un angajat HR → owner | nu (cerere nouă; unicitate / suprapunere sub lock pe angajat, idempotență) | da |
| Decizie MP / HR (`fn_concediu_mp_decide`, `fn_concediu_hr_decide`) | da | **da**, la fiecare pas | **da**: starea așteptată (`depusa` pentru MP, `aprobata_mp` pentru HR; pasul MP semnat de HR: `depusa` + motiv) | da |
| Reasignare (`fn_concediu_hr_reasigneaza`) | da (HR / owner) | **da**: noul aprobator ≠ solicitantul; HR nu reasignează propria cerere | **da**: compară atomic **starea așteptată** (`depusa` / `aprobata_mp`), **`aprobator_id` anterior așteptat** **și `versiune` așteptată** (trimise de client din ce a văzut). **Contractul de apel și citire:** `fn_concediu_hr_lista()` și `fn_concediu_mp_lista()` întorc, pe lângă coloanele afișate, `stare`, `aprobator_id` și `versiune`; `fn_concediu_hr_reasigneaza(cerere, aprobator_nou, motiv, stare_asteptata, aprobator_anterior_asteptat, versiune_asteptata)` și deciziile primesc `versiune_asteptata` (+ starea așteptată). **`versiune`** = coloană nouă monotonă pe `hr_cereri_concediu` (cerere de schemă, aprobare Răzvan), incrementată la **fiecare** reasignare și decizie, deci A → B → A nu poate păcăli compararea; 0 rânduri actualizate = conflict, ecranul se reîncarcă, nu se suprascrie | da, cu motiv; jurnalul înregistrează schimbarea efectivă (vechi → nou). Teste în două sesiuni: (1) doi operatori HR reasignează simultan aceeași cerere → unul reușește, celălalt primește conflict; (2) operatorul 1 vede A, apoi cererea trece A → B → A, iar operatorul 1 încearcă pe versiunea veche → conflict | Tabul „Concedii de aprobat” e vizibil dacă `fn_concediu_mp_lista()` întoarce cel puțin o cerere sau utilizatorul e aprobator desemnat. **Nu se creează cheie de modul și nu se dă `user_module_access` nou pentru MP** — conturile MP nu primesc niciun drept de acces suplimentar (se evită o decizie de drepturi). Dreptul MP e **separat** de modulul HR și nu cere nicio cheie nouă (predicatul de mai sus).
- **Informații indirecte:** afișarea numelui MP către angajat poate sugera proiectul; acceptată ca informare minimă (D11 se poate extinde: doar „managerul de proiect”, fără nume). Răspunsul HR la o observație e text liber și poate conține orice scrie HR; UI-ul HR avertizează „nu include ore, șantier sau sume”. Riscul rezidual (angajatul primește propriile date prin text) și agregatul de zile CO sunt **excepții neconfirmate (D12)**, nu decizii luate.

`/co` are **două momente distincte** [Jak r1 P2]: (1) la activarea portalului unui angajat, tokenul lui `/co` se dezactivează atomic, în aceeași tranzacție (planul r3); (2) închiderea globală a rutei `/co` după pilot (D8).

### 4.2 Observație (mesaj liber, nou)
1. Angajatul trimite → rând în `portal_observatii` (tabel nou, scris doar prin `fn_portal_observatie_depune`; jurnal append-only).
2. Primitor: **HR (Natalia Udrea) preia**; owner / Marilena în copie, ca la corecturile de pontaj. Notificare în ERP (nu mesaj către angajat).
3. **Observația nu modifică niciodată pontajul.** O corecție reală merge pe fluxul existent: HR o transformă în tichet HR cu `metadata.corectura_pontaj`, aprobat de Marilena/owner; pe luna închisă — termenul de 12 ale lunii următoare.
4. Răspunsul HR (text scurt) se întoarce în portal; **fără** câmpuri de pontaj, fără „înainte / după”, fără valori bănești.
5. Limite: max 10 observații/zi/angajat, text curățat (fără HTML), rată pe cont.

## 5. Login și activare — varianta „parola = telefonul”

**Problema.** Telefonul fiecărui angajat îl știu colegii, șeful și HR. Dacă telefonul e parolă, oricine cu numele + numărul poate prelua contul unui coleg **înainte ca acesta să-l activeze**, apoi vede concediul lui (zile, cereri, la cine ajung), iar prin cereri și observații poate scrie în numele lui. Datele sunt mai puțin sensibile decât salariul (care e exclus), dar rămân personale. Mai mult, 98 din 127 angajați nu au niciun cont astăzi: fereastra „contul există, nimeni nu l-a activat” ar fi mare.

**Variante** (toate păstrează identificatorul „nume” ca nume de utilizator afișat, rezolvat pe server; răspunsuri generice, fără enumerarea numelor):

| | Cum intră angajatul prima dată | După aceea | Risc | Efort |
|---|---|---|---|---|
| **A — literal** | utilizator = nume, parolă inițială = telefon, **schimbare obligatorie** la prima logare (PIN 6 cifre) | nume + PIN | **Ridicat**: preluare de cont de către un coleg în fereastra de neactivare; parola inițială previzibilă | mic |
| **B — recomandat** | utilizator = nume, introduce telefonul (perechea nume + telefon identifică fișa, deci omonimii se rezolvă fără listă de nume); primește **cod SMS de unică folosință** pe numărul din fișă (dovada că deține telefonul acum), alege PIN-ul | **cheie de dispozitiv obligatorie** (max. 2 dispozitive) + nume + PIN, la fiecare deschidere (decizia r3) | Mic, **nu zero**: rămân SIM swap, redirecționare, telefon al firmei / comun, număr reciclat sau greșit în fișă. Dependență de SMS-ul existent (Sender GAZPET, kill-switch) | mediu |
| **C — față în față** | HR / șeful de șantier afișează QR de activare 10 min (planul r3, pct. 10 A′) sau cod pe hârtie; activarea **înregistrează atomic primul dispozitiv** | cheie de dispozitiv + nume + PIN (ca B) [Jak r2 P1-2] | Foarte mic | mic; cere prezența |

Recomandare: **B ca regulă, C pentru cei fără telefon propriu / cu număr neconfirmat**, A respins.
- **Confirmarea numerelor** [Jak r1 P1-1, Jak r2 P1-1]: un apel la numărul din fișă dovedește doar controlul numărului, nu titularul. De aceea numărul se confirmă **la angajare, față în față**, odată cu actele (HR consemnează în fișă: cine a confirmat, data) și se **invalidează la orice schimbare de număr** (revine la „neconfirmat”). B se activează doar pentru numere confirmate; restul → C. Riscul rezidual SIM swap se acceptă explicit (D1).
- **Al doilea dispozitiv și resetarea** [Jak r2 P1-2]: al doilea dispozitiv se înregistrează tot prin cod de activare (B sau C), la cererea angajatului, cu limita de 2; pierderea telefonului → HR revocă dispozitivele și reactivează prin C. Nicio autentificare fără dispozitiv înregistrat.
- **C**: cod aleator, unic, cu expirare (10 min la QR, 7 zile la cod pe hârtie), consum atomic, afișat doar operatorului autorizat (HR / șef de șantier cu drept), legat de angajatul selectat, cu jurnal.
- **Cheia de dispozitiv rămâne obligatorie** [Jak r1 P1-2]: fără ea, numele (public) + PIN (10⁶ variante) ar fi atacabile de pe orice telefon. Limitele sunt persistente și atomice în BD, pe cont, dispozitiv și sursă (HMAC pe IP), **inclusiv pentru pasul de activare și pentru codurile SMS** (max. 3 SMS / 24 h / angajat, 5 coduri greșite → blocare). Răspuns și timp de răspuns **uniforme** pentru „nu există / blocat / cod greșit / dezactivat”, ca să nu se poată enumera angajați sau declanșa SMS-uri către alții. În B, telefonul rămâne „parolă” în sensul cerut de Răzvan (e ce știe omul), dar nu poate fi folosit singur.

Reguli comune (indiferent de variantă):
- PIN 6 cifre, hash `bcrypt` în BD; se refuză PIN-urile triviale și data nașterii. (În plan, după r3, un PIN singur nu identifică pe nimeni: de aceea cheia de dispozitiv sau numele rezolvat server-side.)
- Limite persistente în BD, înaintea calculului bcrypt: 5 greșite → blocare 30 min; 10 / 24 h → dispozitiv revocat, reactivare de HR; plafon pe sursă (HMAC pe IP, 30/oră); mesaje generice.
- Telefonul se normalizează (`+40…`); două fișe cu același număr (telefon comun) → activare doar prin C.
- Reset PIN / telefon schimbat: doar HR / owner, cu jurnal; revocă dispozitivele și sesiunile.
- Fără recuperare de parolă prin email; domeniul `teren` nu primește și nu trimite mail.
- Orice SMS de activare este un **mesaj către angajat**: nu se trimite din această sesiune și nu se activează fără „da” (CLAUDE.md pct. 10; regula de anunț de la pct. 13 nu acoperă SMS-urile de activare).

## 6. Ciclul de viață al conturilor

### 6.1 Angajat nou → cont creat singur
- **Contract existent** [Jak r1 P1-5]: `portal_provisioning` cere `provisioning_id` uuid, `email_calculat` unic, `cerut_de` nenul, hash de payload, stări `rezervat/creat/finalizat/anulat`, unicitate pe angajat doar în `rezervat/creat`. Declanșatorul **nu scrie în `portal_provisioning`**; scrie într-o **coadă proprie** `portal_cont_coada` (`employee_id`, cheie stabilă per intenție = `employee_id` + versiunea fișei, stare, încercări). Nicio funcție de sistem nu apelează `fn_portal_cont_pregateste` în v1.
- **Fluxul existent e pornit de un om** [Jak r2 P1-3]: `fn_portal_cont_pregateste(employee_id, cheie)` acceptă doar `auth.uid()` al unui owner sau al unui profil cu modulul `hr`, leagă cheia și hash-ul de acel UID, rezervă emailul `prenume.nume@teren.gazpet.ro` (cu sufix la coliziuni) și ia lock-ul global pe emailuri; `fn_portal_cont_finalizeaza` cere rolul SQL `service_role` (edge-ul de creare). Un job de sistem **nu poate** apela funcția azi (`auth.uid()` nul → `PORTAL_ACCESS_DENIED`).
- **Varianta A (v1, recomandată): trigger propune → HR autentificat apasă „Creează” → edge finalizează.** Declanșatorul (`INSERT` pe `employees` cu `active = true`, inclusiv wizardul „Angajat nou”, sau `active` fals → adevărat) doar înscrie o **propunere** în `portal_cont_coada` (`employee_id`, cheie stabilă = `employee_id` + versiunea fișei, stare, încercări) și alertează HR. Ecranul HR „Conturi portal” listează propunerile; HR apasă „Creează”, iar cheia, `cerut_de` și lock-urile vin din **JWT-ul lui HR**, exact ca în contractul existent. Nu se schimbă niciun RPC existent; „singur” înseamnă: nu uită nimeni (propunerea apare singură, fără pas manual de identificare). Creat doar cu intenție umană = și fără risc de conturi pe fișe greșite.
- **Varianta B (completă automată, doar cu „da” separat):** o cale de sistem nouă (RPC nou `fn_portal_cont_pregateste_sistem`, identitate verificată explicit prin rol SQL, `cerut_de` = UUID de sistem rezervat, proveniență auditabilă, același hash și aceeași ordine de lock: persoană → emailuri → employees → portal_provisioning → conturi_tip → conturi_teren → profiles). Cere modificare de RPC / schemă → aprobare Răzvan, probă pe clonă, review. Reconcilierea după timeout folosește **`provisioning_id` și emailul rezervat**, nu o căutare după alt email.
- **Cine face ce** [Jak r4 P1]: (1) **pregătirea** (`fn_portal_cont_pregateste`) rulează cu **JWT-ul lui HR / owner** (rezervă emailul și `provisioning_id`); (2) edge-ul verifică în cod rolul apelantului și folosește `service_role` pentru **două lucruri, ambele necesare**: API-ul admin Auth (creare utilizator fără parolă, cu `app_metadata = {tip_cont:'teren', employee_id, provisioning_id}` și parolă aleatoare aruncată) și apelul `fn_portal_cont_finalizeaza`, pe care migrarea îl permite exclusiv rolului `service_role`; (3) edge-ul **verifică rezultatul finalizării**; la un rezultat ambiguu (timeout, eroare) reconciliază cu același `provisioning_id` (stare în `portal_provisioning` / `conturi_teren`), fără să creeze din nou.
- Contul nou: `conturi_tip = 'teren'`, rol `teren`, **fără module ERP** (finalizarea refuză dacă există `user_module_access`).
- Backfill pentru cei 98 existenți: DML pe date reale, **în loturi, cu preview → „da”**; nu pornește singur.
- **Regula telefonului** [Jak r3 P2]: telefonul valid **nu** e condiție de creare a contului, ci doar de activare prin B. Fără telefon, cu telefon invalid, dublu sau neconfirmat → contul se poate crea, activarea merge **doar prin C**. Aceeași regulă în coadă, reconciliere și UI; teste pentru telefon lipsă, invalid, duplicat, neconfirmat.
- **Reconciliere durabilă** [Jak r1 P1-6]: Auth și baza nu sunt o tranzacție. Un job periodic (cron, la 15 min) **doar reconciliază și alertează, nu creează conturi**: compară fișele eligibile ↔ coadă ↔ `portal_provisioning` ↔ Auth; propuneri pierdute (trigger cu `EXCEPTION` care a înghițit o eroare) se re-înscriu în coadă, conturi fără fișă eligibilă se semnalează, orice divergență → alertă owner (observabilă, nu doar mesaj). Un **timeout la Auth = rezultat necunoscut**: se caută contul după `provisioning_id` și emailul rezervat (nu după alt email) și se reconciliază, nu se creează orb. Contul rămâne neutilizabil (`in_creare`) până la finalizarea verificată. Concurența creare / închidere / reactivare se testează cu două conexiuni (dblink), ca în ciclul de viață al conturilor.

### 6.2 Contract închis → cont suspendat
- Reutilizează `fn_teren_eligibil` (zi RO; **atenție** [Jak r1 P1-7]: migrarea `20261119a` folosește `termination_date > ziua RO`, adică accesul se oprește **din ziua încetării**, nu după ea — spec-ul NU promite „ultima zi inclusiv”; D9 cere alinierea explicită) + coada `conturi_inchideri_coada` / sweep-ul din ciclul de viață: la `termination_date ≤ azi` sau `active = false`: ban Auth, ștergere sesiuni, dispozitive revocate. Reactivarea nu redă automat accesul (regula existentă: restaurare manuală de owner).
- **Mai multe contracte** [Jak r1 P1-7]: contul teren e legat de **fișa lui**. Garda „aceeași persoană” din R2 compară CNP-ul din **ambele** surse (`hr_employees_private` și `employees.cnp`) + nume / email pentru fișele fără CNP (D7/D11 din ciclul de viață); se disting **două efecte** [Jak r3 P1-2]: (1) **revocarea legăturii teren** — triggerul existent al migrării `20261119a` o face imediat, fail-closed, când fișa A devine neeligibilă, indiferent de B (accesul la portal se oprește); (2) **banul Auth + coada R2** (`conturi_inchideri_coada`) — aici garda „aceeași persoană” decide: fără CNP cunoscut sau cu persoană ambiguă → fără ban automat, doar alertă owner, dar legătura teren e oricum revocată. Deci „fără suspendare” înseamnă „fără ban Auth automat”, **nu** „portalul rămâne deschis”. Nu există mutare automată pe B în v1: dacă există fișă activă B, owner-ul primește alertă și **un om verifică identitatea** (CNP / ambiguitate) înainte ca HR să creeze cont nou pe B prin 6.1 (A). Mutarea automată ar cere modificarea triggerului și a `conturi_teren` (D9, cu aprobare). **Predicatele existente diferă** (portal: `fn_teren_eligibil` / `fn_portal_angajat_eligibil`; R2: garda persoană); orice unificare printr-o funcție comună e modificare de trigger / funcție și cere aprobarea lui Răzvan — până atunci testele de concurență acoperă încetare A ∥ creare B pe ambele.

## 7. Securitate (listă de verificat la review)

1. **Slăbiciunea telefonului** — §5, A respinsă.
2. **Enumerarea angajaților** prin ecranul de login: fără listă de nume, rezolvare pe server, răspunsuri identice pentru „nu există / PIN greșit / blocat”.
3. **Preluare de cont de coleg** — doar B/C; limite și revocare.
4. **Rolul `teren` rămâne fără granturi pe tabele**; orice funcție nouă trece prin inventarul porții E1 (poarta de drepturi + amprentă) — nu se adaugă `GRANT` pe tabele.
5. **`service_role`**: doar în funcția edge de provisioning / suspendare (API admin Auth + `fn_portal_cont_finalizeaza`), justificat; nicio altă funcție nouă nu îl folosește. Fișele a–e sunt în §7b și se copiază în `registru_automatizari` + `public.automatizari` la implementare.
6. **Conținut extern**: textul și poza observațiilor sunt scrise de angajat → date, nu instrucțiuni. Depunerea creează **doar** rândul și notificarea internă către HR; textul / poza **nu autorizează** corecții, mesaje, drepturi sau plăți. Afișare ca text (escapat), nu HTML.
7. **Triggerul de pe `employees`** nu crează conturi direct și nu poate bloca scrierea HR (înscrie cu `EXCEPTION`-handler, alerta merge la owner dacă eșuează).
8. **Hook-ul de token** rămâne trivial / fail-closed (o excepție acolo blochează login-ul tuturor).
9. **Retenție**: observațiile și jurnalele 12 luni; IP doar ca HMAC.
10. Un angajat plecat nu citește nimic după `termination_date`, dar HR păstrează observațiile (istoric).

## 7b. Fișe de securitate pentru automatizările noi [Jak r1 P1-8]

| | Provisioning / suspendare conturi | SMS de activare | Notificare observații |
|---|---|---|---|
| (a) conținut extern citit | nu (doar fișa din BD, scrisă de HR) | telefonul din fișă (introdus de HR); numele + telefonul tastate de angajat la activare | textul și poza angajatului |
| (b) ce scrie / face | propuneri în `portal_cont_coada` (trigger); la „Creează” (HR): `portal_provisioning`, `conturi_*`, cont Auth; ban / sesiuni la încetare | trimite 1 SMS cu cod către numărul din fișă | rând în `portal_observatii`, jurnal, notificare internă HR |
| (c) identitate | edge cu `service_role` pentru API-ul admin Auth și pentru finalizare (altfel nu se poate crea un utilizator fără parolă); pregătirea rulează cu JWT-ul lui HR, finalizarea cu `service_role` doar prin edge (contractul migrării); cronul de reconciliere doar citește și alertează | funcție edge cu secretul SMS (nume în registru), fără `service_role` pe date | funcție DEFINER pe `teren`, fără `service_role` |
| (d) cine o pornește | trigger (doar propune) și cron (doar reconciliază / alertează); crearea o pornește **HR / owner** autentificat, edge cu poartă de **rol** în cod | angajatul, limitat (3 SMS / 24 h / angajat, rată pe sursă); kill-switch SMS | angajatul eligibil, 10 / zi |
| (e) confirmare umană | backfill pe loturi cu preview → „da” Răzvan; crearea fiecărui cont = clic HR (confirmare umană; v1, D10-A); creare complet automată doar cu D10-B și aprobare | activarea de către un angajat nou necesită „da” Răzvan la prima punere în producție; ulterior automat în limitele de mai sus | corecția pontajului **numai** prin tichet HR aprobat (Marilena / owner) |

Retenție: observații și jurnale 12 luni, IP doar HMAC, poze șterse odată cu observația.

## 8. Etape și cine face ce

| Etapă | Conținut | Cine | Aprobări |
|---|---|---|---|
| 0 (acum) | Această specificație + review Jakarinos / Copilot / Gemini + decizii A/B/C | sesiunea Portal angajat | „da” Răzvan pe decizii |
| 1 | Migrare BD: `portal_observatii` (+ jurnal), funcții `fn_portal_concediu_*` (inclusiv rutarea la MP), `fn_portal_observatie_*`; `portal_cont_coada` + trigger de propunere (nu scrie în `portal_provisioning`) | Rocky / cdx | probă pe clonă (apply + rollback + reapply), review Jak, „da” pe migrare |
| 2 | UI `/m` — secțiunile Concediu și Observații; tab ERP „Concedii de aprobat” (MP); ecran HR „Observații” + administrare portal | Rocky / cdx | build + teste, GO Jak, merge după regula de la pct. 1 |
| 3 | Activarea B (SMS) / C (QR) + edge provisioning | Rocky / cdx | „da” pentru edge, secrete, SMS |
| 4 | Pilot 5 persoane alese de Răzvan → backfill pe loturi → închiderea `/co` | coordonatoare + Răzvan | „da” pe fiecare lot |

## 9. Decizii cerute lui Răzvan

| # | Întrebare | Recomandare |
|---|---|---|
| D1 | Login: **B** nume + telefon → cod SMS pe numărul din fișă → PIN + cheie de dispozitiv, rezervă **C** (față în față / QR); riscul SIM swap acceptat | **DECIS de Răzvan, 19.12** |
| D2 | Primitor observații: HR (Natalia) preia, Marilena/owner în copie · sau direct la Marilena | HR preia — **neconfirmat** |
| D3 | Observația poate duce direct la corecție? | **Nu**, doar prin tichetul HR existent — **neconfirmat** |
| D4 | Cererea de concediu când nu se poate determina MP (nepontat în ziua D, șantier / proiect fără MP, MP indisponibil): **A** ultimul pontaj din 14 zile, apoi HR cu motiv · **B** direct la HR / refuz | **A** (§4.1) — șeful = MP e **decis** (19.12), cazurile limită **neconfirmate** |
| D5 | ~~Diurna în portal~~ | **Moot**: pontajul e scos din portal (19.12) |
| D6 | Cei 29 cu cont ERP | **În etapa 1 nu intră**; se adaugă într-o etapă separată, cu cale `authenticated` proprie (§2 pct. 7) |
| D7 | Pilot cu 5 oameni înainte de toți cei 98 | Da |
| D8 | `/co` vechi | Dezactivat per angajat la activarea portalului; închis global după pilot (planul r3, Q4) |
| D9 | Încetarea contractului: accesul se oprește **din** ziua încetării (migrarea existentă) sau după ea? La persoană cu două contracte: contul se mută pe fișa activă? | Din ziua încetării (aliniat cu 19a). La două contracte: v1 = revocare + cont nou pe fișa activă prin HR (A); mutare automată = etapă ulterioară (B), cu aprobare |
| D10 | Crearea contului: **A** trigger propune, HR apasă „Creează” (nu schimbă RPC-urile existente) · **B** complet automat (RPC nou de sistem, aprobare + probă pe clonă) | **A** în v1 — **neconfirmat** |
| D12 | Excepții de la „fără pontaj în portal”: **A** (recomandat) se afișează numărul de zile CO efectuate (agregat) și răspunsul HR rămâne text liber, cu avertisment în UI · **B** zile CO efectuate fără afișare (doar „rămas”) și răspunsuri HR doar din șabloane scurte | **neconfirmat**; A |
| D13 | **Precondiția de drepturi** (restrângerea politicilor `hr_cereri_*` + RPC-urile concediului) și riscul acceptat al instantaneului de rutare (MP „vechi” poate citi cererea până la reasignare) | **neconfirmat**; recomand ambele: fără restrângere, aprobarea de către MP nu intră în producție |
| D11 | Mai vrea Răzvan ecranul „Observații” (mesaj liber, fără pontaj vizibil)? Dacă nu, etapa 1 = doar Concediu | **neconfirmat**; recomand păstrarea, ca canal către HR |

## 10. Întrebări deschise

- „Marilena aprobă corecturile”: `poateDecide` cere `is_owner`; confirmăm dacă Marilena are `is_owner` sau decizia o ia Răzvan pe tichet?
- Calitatea telefoanelor din fișe (SELECT agregat, 19.12): 126 din 127 de fișe active au număr în format de mobil RO, **0 numere duplicate**. Rămâne de aflat dacă numerele sunt ale angajaților sau ale firmei (nu se vede din BD) — o confirmă HR.
- Politica de retenție pentru observații (12 luni propus).
- Limba: RO implicit; EN din planul r3 rămâne opțional.
- **Domeniul față de planul existent** [Jak r1 P2]: inventarul („Inventarul meu”) și ecranul „De aprobat” din planul r3 sunt **în afara etapei 1**. Aprobarea de către șef trece acum la managerul de proiect, într-un tab ERP (§4.1), nu în portalul teren; rutele din `hr_concediu_rute` nu se mai completează pentru concediu.
- Idempotență observații [Jak r1 P2]: cheie per intenție (uuid generat de client + hash de conținut), limita de 10 / zi numărată atomic în fusul Europe/Bucharest; retry-ul nu duplică observația sau notificarea.
- Cifra „risc mic” pentru B înseamnă „mai mic decât A”, nu „zero”; riscul rezidual se acceptă explicit în D1.
