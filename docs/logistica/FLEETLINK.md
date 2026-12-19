# FleetLink (Atlas Copco) → ERP — faza 1: orele de funcționare

Aprobat de owner pe 18.12.2026. Faza 1 = orele de funcționare ale utilajelor Atlas Copco din contul FleetLink (azi: 2 compresoare Y35 și
1 uscător CDR+ 980), citite automat o dată pe zi și la cerere. FleetLink se **citește**; în FleetLink nu se scrie nimic și nu se trimite
nicio comandă către utilaje.

## Ce face

1. Funcția edge `fleetlink-sync` ia un token (OAuth2 `client_credentials`, autentificare HTTP Basic), citește **toate** paginile din
   endpoint-ul extins AEMP 2.0 (`<endpoint>/1`, apoi `Links` cu `rel = next`, doar pe aceeași adresă https) și scoate, pentru fiecare
   utilaj, seria și `CumulativeOperatingHours` (`Hour` + `datetime`).
2. Trimite rezultatul la BD (`fn_fleetlink_rulare_inchide`), care, într-o singură tranzacție:
   * leagă seria de un utilaj din ERP (vezi „Legarea seriei”);
   * judecă fiecare citire nouă (vezi „Judecata”);
   * scrie orele bune prin **același mecanism ca EvoGPS**: un rând în `logistica_telemetrie_zilnica` (activ + zi + sursa `fleetlink`,
     `ore_motor_secunde`) → trigger-ul existent urcă `logistica_active.ore_actuale_evogps` (doar în sus) → `v_active_km_ore.ore_live`
     (maximul surselor) → alertele de revizie la ore;
   * scrie jurnalul rulării (`logistica_fleetlink_rulari`) și fiecare citire (`logistica_fleetlink_citiri`).
3. În Logistică → Alimentări, lângă importurile EvoGPS: butonul **„🛰️ Sincronizează FleetLink”** (doar owner / admin logistică) și,
   sub el, rezultatul ultimei sincronizări; un click pe rezultat deschide jurnalul și lista citirilor de verificat.

## Legarea seriei

Seria din FleetLink se potrivește **exact** cu câmpul „Serie șasiu” (`logistica_active.serie_sasiu`) al utilajului, după aceeași formă
canonică pe ambele părți: fără spații, litere mari, doar `A–Z 0–9 . _ / -` (1–64 caractere). Regula e o singură funcție SQL
(`fn_fleetlink_serie_canonica`), cu o copie în funcția edge verificată pe același tabel de cazuri (paritate).

* un singur utilaj nevândut cu seria → **legată**;
* niciunul → **nelegată** (raportată în jurnal; nu se ghicește);
* mai multe → **ambiguă** (raportată; nu se alege unul);
* utilajele vândute nu se leagă.

## Judecata unei citiri noi (aceleași reguli ca `citireNeverosimila` din `src/lib/service.js`)

Referința = **ultima citire bună** (validă) a aceluiași utilaj. Citirile suspecte **nu** se scriu în ore și **nu** devin referință.

| Ordinea | Motiv | Când |
|---|---|---|
| 1 | `viitor` | momentul citirii e în viitor (peste acum + 10 minute) |
| 2 | `plafon` | peste 50.000 h |
| 3 | `veche` | momentul e cel mult egal cu momentul referinței |
| 4 | `scade` | orele sunt mai mici decât ale referinței (orele nu scad niciodată) |
| 5 | `ritm` | creșterea depășește (zile calendaristice + 1) × 24 h, ziua în ora României |
| — | validă | altfel: scrisă în telemetrie |

Idempotență: aceeași serie + același moment FleetLink = o singură citire (index unic). O citire primită din nou cu aceleași ore =
„repetată”; cu alte ore = „conflict” (nu se suprascrie nimic). Rândul de telemetrie al zilei se actualizează doar în sus.

## Ce se schimbă în altă parte

* `logistica_telemetrie_zilnica.sursa` acceptă `fleetlink`. Rândurile `fleetlink` le scrie **doar** sincronizarea (trigger de gardă:
  din aplicație = refuz), ca nimeni să nu poată pune ore „de la FleetLink” de mână.
* Alerta globală „Ultima telemetrie EvoGPS: acum N zile” (`v_logistica_alerte_globale`) și bannerul „Ultimul import” din Alimentări
  numără acum **doar** rândurile EvoGPS: altfel sincronizarea zilnică FleetLink le-ar ține mereu „la zi” și ar ascunde un import EvoGPS
  întârziat.
* Importul EvoGPS își sortează rândurile după utilaj (apoi zi) înaintea salvării: sincronizarea FleetLink blochează utilajele în aceeași
  ordine (toate odată, înaintea scrierilor), deci cele două nu se pot bloca reciproc. Tot sub acest blocaj se reverifică asocierea
  serie → utilaj: o serie corectată sau un utilaj vândut chiar în timpul sincronizării e văzut; o asociere schimbată între timp oprește
  rularea fără să scrie nimic (o reia rularea următoare).
* `ore_actuale_evogps` primește și orele FleetLink (același trigger, doar în sus). Pentru un utilaj care ar avea și tracker EvoGPS, și
  FleetLink, valoarea = maximul celor două.

## Cine pornește

* **pg_cron**, jobul `fleetlink_sync`, `20 4 * * *` UTC = 06:20 ora României iarna (07:20 vara), cu antetul intern din Vault.
* **Butonul**, doar owner sau admin pe `logistica` / `logistica.active` (intrare explicită în acces; rolul singur nu ajunge).
  Dreptul se verifică în funcția edge (cu JWT-ul utilizatorului) **și** se reverifică în BD.
* O singură sincronizare odată; o rulare rămasă „în curs” peste 15 minute devine „abandonată”; butonul pornește cel mult o dată la 2 minute.

## Fișa de securitate (CLAUDE.md pct. 7)

* **(a) Conținut extern citit:** răspunsurile FleetLink (token + flotă). Flota: JSON (calea principală) sau, dacă JSON-ul nu se poate citi,
  XML ISO 15143-3 (19.12.2026: din edge-ul Supabase FleetLink răspunde `text/xml`), citit cu un parser propriu fără dependențe care
  refuză DOCTYPE / ENTITY / entități necunoscute și are limite de adâncime și noduri; XML-ul se transformă în aceeași formă ca JSON-ul. Se păstrează doar seria canonică, momentul și valoarea
  orelor și **numele** câmpurilor (pentru faza 2). Răspunsul brut nu se salvează în BD. **Excepție de diagnostic (19.12.2026):** la un
  răspuns de neînțeles (`raspuns_invalid` / `token_invalid`), jurnalul funcției edge și răspunsul către apelant primesc un diagnostic
  **structural, fără niciun text din corp** (review #1445 r1: niciun filtru nu garantează că un text arbitrar nu conține secrete): statusul,
  tipul MIME de bază (doar din listă, altfel `altul`), mărimea, primul caracter (din listă), forma (json / html / text / gol), la JSON
  care chei dintr-o **listă fixă** (`CHEI_CUNOSCUTE`) apar pe primul nivel și în `Fleet` + **câte** sunt altele (r2: un nume de cheie poate
  fi el însuși un secret) și ce cuvinte dintr-o **listă fixă** (`SEMNALE`: cloudflare, captcha, login …) apar în corp. La token: doar status
  / tip / mărime. Diagnosticul NU intră în BD: nu e în rezultatul închiderii și NU e în răspunsul către cron (pg_net păstrează corpul
  răspunsului în `net._http_response`); îl primesc doar jurnalul funcției și butonul (owner / admin logistică). Totul e tratat ca date.
* **(b) Ce poate scrie / face:** doar prin două RPC-uri: jurnalul rulării, citirile, rândurile de telemetrie `fleetlink` (→ trigger-ul
  existent urcă `ore_actuale_evogps`). Nu trimite mailuri / mesaje, nu atinge bani sau drepturi. Nicio scriere spre FleetLink.
* **(c) Identitate:** funcția edge folosește `service_role` pentru cele două RPC-uri, pentru că rularea zilnică nu are utilizator și
  pentru că un client al aplicației nu trebuie să poată trimite citiri inventate (RPC-urile au EXECUTE **doar** pentru `service_role`).
  Pe tabelele noi `service_role` nu are niciun drept direct. JWT-ul utilizatorului se folosește doar pentru verificarea dreptului.
  Credențialele FleetLink: Edge Secrets `FLEETLINK_TOKEN_URL`, `FLEETLINK_USERNAME`, `FLEETLINK_PASSWORD`, `FLEETLINK_ENDPOINT_EXT`.
* **(d) Cine o poate porni:** pg_cron cu secretul intern (Vault `INTERN_EDGE_SECRET`) sau un utilizator real cu drept (owner / admin
  logistică). `verify_jwt` nu ajunge (cheia anon e un JWT valid) — poarta e în cod; funcția se publică cu `verify_jwt = false` (NO_JWT).
* **(e) Confirmare umană:** nu e necesară pentru citire; citirile suspecte / nelegate nu intră în ore și rămân de verificat de om în jurnal.

Regula tare (a) + (b): citește conținut extern **și** scrie — de aceea pornirea e pe poartă de rol / secret intern, scrierea e doar prin
RPC-uri cu validare strictă a formei, iar citirile neplauzibile nu se scriu.

## Rândul propus pentru `registru_automatizari` / `public.automatizari` (de scris de coordonatoare, după livrare)

| Câmp | Valoare propusă |
|---|---|
| nume | FleetLink — sincronizarea orelor (Atlas Copco) |
| tip | edge function + pg_cron |
| unde | edge `fleetlink-sync`; jobul pg_cron `fleetlink_sync` (`20 4 * * *` UTC); migrările 20270302a / 20270302b |
| ce face | citește orele de funcționare din FleetLink (AEMP 2.0) și le scrie ca telemetrie `fleetlink` (doar citiri plauzibile) |
| conținut extern (a) | răspunsurile JSON FleetLink (doar serie, moment, ore, nume de câmpuri păstrate) |
| scrie / trimite (b) | `logistica_fleetlink_rulari`, `logistica_fleetlink_citiri`, `logistica_telemetrie_zilnica` (sursa `fleetlink`) → `ore_actuale_evogps`; fără mail / mesaje / bani / drepturi |
| identitate (c) | `service_role` doar pe 2 RPC-uri (`fn_fleetlink_rulare_porneste`, `fn_fleetlink_rulare_inchide`) |
| cine pornește (d) | pg_cron (x-intern-secret din Vault) sau buton owner / admin logistică (JWT + drept reverificat în BD) |
| confirmare (e) | nu; suspectele rămân de verificat în jurnal |
| secrete_nume | `FLEETLINK_TOKEN_URL`, `FLEETLINK_USERNAME`, `FLEETLINK_PASSWORD`, `FLEETLINK_ENDPOINT_EXT` (Edge Secrets); `INTERN_EDGE_SECRET` (Vault) |
| stare | propus (activ după pasul 5 din livrare) |

## Ordinea de livrare (o face coordonatoarea, cu „da”-ul owner-ului)

1. Proba pe clonă: `scripts/probe/proba_20270302a_fleetlink.sh` (verifică întâi md5 al view-ului de alerte; dacă diferă, se oprește
   fără să scrie nimic).
2. Migrarea `20270302a` (runner-ul oficial).
3. Secretele `FLEETLINK_*` în Edge Secrets; publicarea funcției `fleetlink-sync` (`verify_jwt = false`, deja în NO_JWT).
4. Merge pe cod (butonul apare doar după migrare: fără funcția de drept nu se afișează nimic).
5. O sincronizare din buton (owner): jurnalul arată utilajele citite, legate, nelegate.
6. Migrarea `20270302b` (cronul) — refuză dacă nu există o rulare manuală reușită.
7. Rândul din `registru_automatizari` / `public.automatizari`.

Revenirea: `20270302b` întâi (scoate cronul), apoi `20270302a` (refuză dacă există rulări sau ore FleetLink — decizie separată).

## Alarme / mentenanță → faza 2

Structura exactă a câmpurilor extinse (`Maintenance`, presiuni, alarme) nu e documentată pentru contul nostru și nu am un răspuns real
de la FleetLink, deci în faza 1 **nu** se interpretează nimic din ele (nu se ghicesc semnificații). Jurnalul fiecărei rulări păstrează
**numele** câmpurilor primite (`campuri`), fără valori — din primele rulări reale se vede exact ce trimite FleetLink, iar faza 2 se
proiectează pe acel conținut.

## Limite cunoscute

* Contor înlocuit (controler nou, ore pornite de la zero): toate citirile următoare ies „scade” până la o decizie umană; faza 1 nu are
  „acceptă ca referință nouă” (aceeași limită ca la `citireNeverosimila`).
* O citire rămasă „nelegată” nu se re-leagă singură după ce se completează seria pe utilaj; se leagă citirile **următoare**
  (FleetLink trimite un moment nou cel puțin la fiecare zi de funcționare).
* Ștergerea unui rând de telemetrie `fleetlink` (doar owner) nu coboară `ore_actuale_evogps` (ca la EvoGPS).

## Teste

* `src/fleetlinkSync.test.js` — funcția edge: răspuns cu 3 utilaje, paginare, adrese străine / bucle, răspuns gol, 401 la token,
  erori de flotă, termen depășit, elemente necitibile, poarta (fără JWT, cheia anon, fără drept, secret intern), jurnalul fără date.
* `src/fleetlinkMigrare.test.js` — verificări statice ale migrărilor (gărzi, ordinea lock-urilor, md5, paritate edge ↔ BD, NO_JWT, cron).
* `src/lib/fleetlinkUi.test.js` — textele ecranului.
* `scripts/pglite/test_logistica_fleetlink_local.mjs` — SQL-ul real pe PostgreSQL 17 (PGlite): refuzurile migrării, drepturile,
  serie nelegată / ambiguă / vândută, ore mai mici, ritm, plafon, viitor, veche, repetată, conflict, scriere eșuată (nimic scris),
  alerta EvoGPS, paritatea seriei, revenirea (stare identică), 12 mutanți.
* `scripts/probe/proba_20270302a_fleetlink.sh` — pe clonă (PostgreSQL real, concurență cu două sesiuni).
