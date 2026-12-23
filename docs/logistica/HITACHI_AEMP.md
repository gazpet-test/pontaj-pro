# Hitachi (Telematics API, ISO 15143-3 / AEMP 2.0) → ERP — PLAN (fără cod încă)

Stare la 19.12.2026: **plan**, nimic implementat. Accesul la API-ul Hitachi (varianta standard, date o dată la 24 h) e cerut de la
importator pentru 6 excavatoare proprii (ZX210 / ZX250 / ZX300); contul și datele de acces vin de la el, după un set de poze pe utilaj.
Până nu avem **datele de acces + documentația + un răspuns real**, nu se scrie cod Hitachi: autentificarea, adresa de start, paginarea și
câmpul care poartă seria nu se ghicesc (aceeași regulă ca la FleetLink, `docs/logistica/FLEETLINK.md`).

Ținta: aceeași conductă ca FleetLink (Atlas Copco, același standard, LIVE din 12.2026) citește și Hitachi — orele de funcționare intră
ca telemetrie, legate de utilaj după seria de șasiu, cu aceeași judecată a citirilor și același jurnal.

## Ce se refolosește și ce se confirmă după răspunsul real

| Piesă | Unde | Pentru Hitachi |
|---|---|---|
| Cererea HTTP cu termen, plafon de octeți, fără redirecționări | `_shared/fleetlink.mjs` (`cerere`) | se refolosește |
| Parserul XML (fără DOCTYPE / ENTITY, limite) | `parseazaXml` | se refolosește |
| Forma canonică a seriei | `fn_fleetlink_serie_canonica` + `serieCanonica` (paritate testată) | se refolosește |
| Judecata citirii (viitor / plafon / veche / scade / ritm) | `fn_fleetlink_rulare_inchide` | aceleași reguli; referința pe (furnizor, utilaj), vezi mai jos |
| Scrierea orelor | telemetrie zilnică → trigger-ul existent → `v_active_km_ore.ore_live` (maximul surselor) | același mecanism, altă `sursa` |
| Dreptul de pornire și poarta funcției edge | `fn_fleetlink_drept`, `poarta()` | se refolosesc |
| Adresa de start + paginarea | `citesteFlota`: `<endpoint>/1`, `Links rel=next`, `Bearer` | **de confirmat** pe răspunsul Hitachi |
| Autentificarea | `obtineToken`: OAuth2 `client_credentials` cu Basic | **de confirmat**; se implementează DOAR varianta folosită efectiv |
| Extragerea identității | JSON FleetLink: utilajul e cheia (`{ "<serie>": … }`); XML: doar `SerialNumber` | **de extins**: forma standard ISO cu `EquipmentHeader` (`PIN`, `SerialNumber`) |
| Momentul orelor | `momentValid`: cu fus orar, altfel citire invalidă | se refolosește; formatul Hitachi de confirmat |

**Identitatea**: seria din ERP e PIN-ul complet (17 caractere, ca pe plăcuță). Pentru Hitachi se citește și se păstrează `PIN` până la
legare; dacă un utilaj vine fără PIN, citirea lui e „invalidă” (numărată în jurnal) — **fără rezervă tacită pe seria scurtă**. Dacă
Hitachi trimite doar serii scurte, legarea cere o corespondență explicită (decizie separată).

**Ore pe zi și ore cumulate pe același utilaj**: EvoGPS scrie pe aceste excavatoare ore PE ZI, Hitachi va scrie ore CUMULATE, ambele în
`logistica_telemetrie_zilnica.ore_motor_secunde` (cu `sursa` diferită). Azi BD-ul citește coloana doar ca **maxim** (trigger-ul de ore și
`v_active_km_ore`), iar ecranele citesc telemetria doar cu filtrul `sursa = 'evogps'`, deci nu se strică nimic; alertele de revizie vor folosi
intenționat contorul cumulat. **Regulă pentru orice cod nou**: o sumă, un consum pe oră sau o diferență între rânduri pe `ore_motor_secunde`
filtrează ÎNTÂI sursa (`evogps` = ore pe zi; `fleetlink` / `hitachi` = contor cumulat).

## Varianta recomandată: o singură conductă, furnizorul ca parametru

### BD — o migrare nouă (NEAPLICATĂ, cu revenire, prin runner), după răspunsul real

**Baza**: starea de după 20270302d (corpul lui `fn_fleetlink_rulare_inchide` din 20270302d, nu cel din 20270302a). Preflight sub lock-ul
DDL al fiecărui obiect înlocuit: corpul exact (md5 pe `prosrc` fără CR), proprietarul, SECURITY DEFINER / INVOKER, `proconfig`
(`search_path`), ACL-ul și amprenta atributelor pe care `CREATE OR REPLACE` le poate rescrie (ca în 20270302d) — înainte și după, inclusiv
pentru wrapper-e.

* **Tabele**: `logistica_fleetlink_rulari` și `logistica_fleetlink_citiri` primesc `furnizor text NOT NULL DEFAULT 'fleetlink'`,
  CHECK `furnizor IN ('fleetlink', 'hitachi')`; rândurile existente rămân `fleetlink`. Pe rulări `UNIQUE (id, furnizor)`; pe citiri
  FK compus `(rulare_id, furnizor) → rulari (id, furnizor)`, ca o citire să nu poată avea alt furnizor decât rularea ei. Citirile primesc
  furnizorul DOAR din rulare.
* **Unicitate** (L16): index unic `(furnizor, serie, citit_la)` în locul `(serie, citit_la)`, și **aceeași cheie** în căutarea
  „repetată / conflict” din închidere.
* **Referința judecății**: ultima citire validă pe **(furnizor, utilaj)** — contoarele a doi furnizori nu se compară între ele.
* **Telemetrie**: CHECK-ul `sursa` + `'hitachi'`. Garda de proveniență (`fn_telemetrie_fleetlink_garda`, rămâne SECURITY INVOKER) verifică
  OLD și NEW pentru AMBELE surse, inclusiv schimbarea sursei unui rând (din / spre `fleetlink` / `hitachi`); scrie doar proprietarul RPC-ului.
  Drepturile restrictive pe tabelele noi și excepția existentă (ștergerea de către owner) rămân neschimbate.
* **RPC-uri noi**: `fn_aemp_rulare_porneste(p_furnizor, p_apelant, p_user)` și `fn_aemp_rulare_inchide(p_rulare, p_rezultat,
  p_furnizor_asteptat)`; REVOKE de la PUBLIC / anon / authenticated, EXECUTE doar `service_role`. Închiderea ia furnizorul din rândul
  rulării blocate și refuză dacă diferă de cel așteptat.
* **Wrapper-ele vechi** `fn_fleetlink_rulare_porneste / _inchide` (aceleași semnături, proprietar, ACL) doar deleagă:
  `fn_aemp_*(…, 'fleetlink')`. Wrapper-ul de închidere NU blochează nimic el însuși: refuzul unei rulări `hitachi` se face în funcția
  nouă, după ordinea normală a blocajelor (altfel ar lua rularea înaintea advisory-ului).
* **Blocajele** (L06): aceeași cheie consultativă ca azi (`logistica_fleetlink`) pentru toți furnizorii, și în timpul tranziției.
  Ordinea: advisory → rândul rulării `FOR UPDATE` → utilajele candidate în ordinea id-ului → rândul de telemetrie al sursei. Verificarea
  „o rulare în curs” rămâne globală (oricare furnizor). Advisory-ul e pe tranzacție: exclusivitatea între pornire și închidere (cu apelul
  HTTP între ele) o dă rândul persistent „în curs”, nu un lock ținut. Limita de 2 minute la buton rămâne globală.
* **Poarta Izometrie** (L15, lecția 20270302d): corpurile DEFINER noi și wrapper-ele fără `set_config` și fără cuvântul „cast”;
  postcondiție `fn_izo_porti_lipsa() = '{}'` după aplicare, după revenire și după retragerea wrapper-elor.
* **Revenirea** (L14): sub lock, refuză dacă există ORICE rulare / citire / telemetrie `hitachi`; nu șterge niciodată istoricul FleetLink
  (scoate coloana `furnizor` doar când toate rândurile sunt `fleetlink`), reface indexul vechi și corpurile 20270302d exacte, verifică
  postcondițiile, inclusiv poarta Izometrie. Ordinea revenirii aplicației, înaintea schemei: (1) oprirea pornirilor (cronul `hitachi_sync`
  scos, butonul Hitachi retras); (2) încheierea rulărilor în curs (sau „abandonate” după 15 minute); (3) repunerea wrapper-elor, dacă
  fuseseră retrase; (4) republicarea funcției edge FleetLink compatibile cu RPC-urile vechi; (5) abia apoi revenirea schemei.
* **Retragerea wrapper-elor**: migrare SEPARATĂ, abia după ce funcția edge FleetLink nouă e publicată și nu mai există apeluri vechi
  (nicio rulare „în curs” pornită pe calea veche).

### Funcția edge — o logică comună, câte o intrare pe furnizor

* `_shared/aemp.mjs` = logica mutată din `fleetlink.mjs`, cu un obiect de configurare pe furnizor: numele secretelor, autentificarea,
  adresa de start / paginarea, extractorul identității, furnizorul trimis la BD.
* `_shared/fleetlink.mjs` = configurarea FleetLink + reexport. Pasul 1, refactorizarea mecanică (aceleași RPC-uri vechi, fără publicare):
  **testele FleetLink existente rămân neschimbate și verzi** — testele verzi reduc riscul, nu îl anulează. Pasul 2, trecerea la `fn_aemp_*`:
  testele fixează azi numele RPC-urilor vechi, deci verificările de transport (nume RPC, parametri) se adaptează, iar cazurile și
  rezultatele funcționale rămân aceleași.
* Intrare nouă `hitachi-sync` (în lista NO_JWT a publicării, ca `fleetlink-sync`): cron, jurnal și eșecuri separate de FleetLink.
* Secrete proprii (L10, fără rezervă pe FLEETLINK_*), nume propuse — finale după documentație: `HITACHI_TOKEN_URL` (doar la OAuth2),
  `HITACHI_USERNAME`, `HITACHI_PASSWORD`, `HITACHI_ENDPOINT`.

### Programare și ecran

* Ecran: butonul FleetLink primește furnizorul ca proprietate → două butoane („Sincronizează FleetLink”, „Sincronizează Hitachi”),
  fiecare cu jurnalul lui (filtru pe `furnizor`). **Se publică înaintea primei rulări Hitachi**, altfel jurnalul vechi le-ar arăta ca FleetLink.
* Job pg_cron separat `hitachi_sync`, `40 4 * * *` UTC = 06:40 iarna, 07:40 vara (20 de minute după FleetLink), într-o migrare separată.
  Refuză dacă nu există o rulare manuală `hitachi` reușită CU citiri: `legate` > 0 și `noi_valide` > 0 (o rulare `ok` fără citiri valide
  nu dovedește nimic). Proba manuală se compară de om cu cele 6 utilaje (toate legate, orele apropiate de contoarele din poze).

## De ce nu celelalte variante

* **Tabele și funcții separate pentru Hitachi** (copie): fără modificarea RPC-urilor FleetLink (dar tot atinge telemetria și mecanismele
  comune — CHECK-ul sursei, garda), și dublează ~400 de rânduri de SQL de judecată
  (L19: o singură definiție) și dublează review-ul; orice corectură ulterioară trebuie făcută de două ori.
* **Hitachi prin funcțiile FleetLink, fără coloana `furnizor`**: orele Hitachi ar apărea în jurnal și în telemetrie ca „FleetLink”
  (proveniență falsă), iar idempotența (serie + moment) n-ar mai deosebi furnizorii. (Secretele și cronul ar putea rămâne separate și așa;
  motivul respingerii e proveniența și idempotența.)

## Ordinea de lucru

1. Datele de acces + documentația + confirmarea eligibilității de la importator (după poze).
2. Credențialele în fișierul local de secrete al serverului (coordonatoarea, cu acordul owner-ului); o citire de probă, doar citire,
   care raportează DOAR structura răspunsului (autentificare, adresa de start, paginare, ce câmp poartă PIN-ul, fusul orar), fără date în repo.
3. Cod: migrarea + revenirea + testul PGlite extins (ambii furnizori, FK-ul compus, unicitatea și referința pe furnizor, garda pe ambele
   surse OLD / NEW, wrapper-ele, revenirea cu istoric FleetLink) + probele pe PostgreSQL real (concurență, regresia porții Izometrie);
   refactorizarea edge cu testele FleetLink neschimbate, `hitachi-sync`, butoanele. Review Jakarinos până la GO.
4. Livrarea (coordonatoarea, cu acordul owner-ului): proba pe clonă → migrare → publicarea edge FleetLink (nouă) + ecranul → secretele
   Hitachi → publicarea `hitachi-sync` → rulare manuală verificată → cron → registrul automatizărilor → abia apoi retragerea wrapper-elor.

Estimare: migrare ~350 de rânduri + revenire, edge ~150 de rânduri mutate + ~100 noi, ecran ~40; review 3–5 runde.
