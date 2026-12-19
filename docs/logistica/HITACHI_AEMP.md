# Hitachi (Telematics API, ISO 15143-3 / AEMP 2.0) → ERP — PLAN (fără cod încă)

Stare la 19.12.2026: **plan**, nimic implementat. Accesul la API-ul Hitachi (varianta standard, date o dată la 24 h) e cerut de la
importator pentru 6 excavatoare proprii (ZX210 / ZX250 / ZX300); contul și datele de acces vin de la el, după un set de poze pe utilaj.
Până nu avem **datele de acces + documentația + un răspuns real**, nu se scrie cod: tipul de autentificare și forma seriei în răspuns
nu se ghicesc (aceeași regulă ca la FleetLink, `docs/logistica/FLEETLINK.md`).

Ținta: aceeași conductă ca FleetLink (Atlas Copco, același standard, LIVE din 12.2026) citește și Hitachi — orele de funcționare intră
ca telemetrie, legate de utilaj după seria de șasiu, cu aceeași judecată a citirilor și același jurnal.

## Ce e deja comun (se refolosește, nu se copiază)

| Piesă | Unde | Pentru Hitachi |
|---|---|---|
| Paginarea `Links rel=next`, cererea cu termen și plafon | `_shared/fleetlink.mjs` (`citesteFlota`, `cerere`) | identic |
| Parserul XML ISO 15143-3 (fără DOCTYPE / ENTITY) | `parseazaXml`, `fleetDinXml` | identic |
| Forma canonică a seriei | `fn_fleetlink_serie_canonica` + `serieCanonica` (paritate testată) | identic |
| Judecata citirii (viitor / plafon / veche / scade / ritm) | `fn_fleetlink_rulare_inchide` | identic (plafonul 50.000 h acoperă excavatoarele) |
| Scrierea orelor | telemetrie zilnică → trigger-ul existent → `v_active_km_ore.ore_live` (maximul surselor) | identic, altă `sursa` |
| Dreptul de pornire | `fn_fleetlink_drept` (owner / admin logistică) | identic |
| Poarta funcției edge | `poarta()` (secret intern SAU JWT + drept reverificat) | identic |

Verificat (19.12.2026): în BD, `ore_motor_secunde` din telemetrie e citit doar ca **maxim** (trigger-ul de ore și `v_active_km_ore`),
deci orele cumulate Hitachi pot sta lângă rândurile EvoGPS ale aceluiași utilaj (care au ore pe zi) fără să strice un total.

## Ce e specific furnizorului (de aflat din documentația Hitachi)

1. **Autentificarea**: OAuth2 `client_credentials` cu Basic (ca FleetLink), Basic direct pe flotă sau altceva. Se implementează DOAR
   varianta folosită efectiv.
2. **Forma răspunsului**: JSON-ul extins FleetLink are utilajul ca cheie (`{ "<serie>": { … } }`); forma standard ISO 15143-3 are
   `EquipmentHeader` (`SerialNumber`, `PIN`) în fiecare utilaj. Extractorul primește și forma standard (JSON și XML).
3. **Identitatea utilajului**: seria din ERP e PIN-ul complet (17 caractere, ca pe plăcuță). Dacă răspunsul are `PIN`, legarea se face
   pe `PIN`; dacă are doar o serie scurtă, legarea NU se ghicește (ar trebui o coloană / tabelă de corespondență, decizie separată).
4. **Momentul orelor**: cu fus orar (altfel citirea e invalidă, ca acum).

## Varianta recomandată: o singură conductă, furnizorul ca parametru

### BD — o migrare nouă (NEAPLICATĂ, cu revenire, prin runner), după răspunsul real

* `logistica_fleetlink_rulari` și `logistica_fleetlink_citiri`: coloană `furnizor text NOT NULL DEFAULT 'fleetlink'`,
  CHECK `furnizor IN ('fleetlink', 'hitachi')`; rândurile existente rămân `fleetlink` (valoarea implicită).
* Unicitatea citirilor: `(furnizor, serie, citit_la)` în loc de `(serie, citit_la)` (L16: cheia completă + domeniul).
* `logistica_telemetrie_zilnica.sursa`: + `'hitachi'`; garda de proveniență acoperă ambele surse (rândurile lor le scrie doar
  sincronizarea).
* RPC-uri: `fn_aemp_rulare_porneste(p_furnizor, p_apelant, p_user)` și `fn_aemp_rulare_inchide(p_rulare, p_rezultat)` — furnizorul la
  închidere se ia din rândul rulării, nu din parametru (nu poate fi amestecat). Legarea și judecata = corpul actual, cu `sursa` și
  `furnizor` din rulare. `fn_fleetlink_rulare_porneste / _inchide` rămân, ca apeluri subțiri spre noile funcții cu `'fleetlink'`, până
  la publicarea funcției edge noi; se retrag într-o migrare SEPARATĂ, după publicare.
* Blocajul: rămâne UN blocaj consultativ global pentru toate sincronizările AEMP (o rulare odată, oricare furnizor). Rulările durează
  sub 90 s, cronurile sunt la ore diferite; o apăsare de buton peste altă rulare primește „ocupat”. Ordinea blocajelor nu se schimbă
  (advisory → rularea → utilajele în ordinea id-ului).
* Atenție la poarta Izometrie (lecția 20270302d): corpurile DEFINER noi fără `set_config` și fără cuvântul „cast”; amprentele
  funcțiilor înlocuite verificate înainte (corpul exact) și după.

### Funcția edge — o logică comună, câte o intrare pe furnizor

* `_shared/aemp.mjs` = logica generică mutată din `fleetlink.mjs`, cu un obiect de configurare pe furnizor: numele secretelor, modul de
  autentificare, numele furnizorului trimis la BD.
* `_shared/fleetlink.mjs` = configurarea FleetLink + reexport; **testele FleetLink existente rămân neschimbate și verzi** (dovada că
  FleetLink se comportă identic).
* Intrare nouă `hitachi-sync` (în lista NO_JWT a publicării, ca `fleetlink-sync`): cron, jurnal și eșecuri separate de FleetLink.
* Secrete proprii (L10, fără rezervă pe FLEETLINK_*), nume propuse — finale după documentație: `HITACHI_TOKEN_URL` (doar la OAuth2),
  `HITACHI_USERNAME`, `HITACHI_PASSWORD`, `HITACHI_ENDPOINT`.

### Programare și ecran

* Job pg_cron separat `hitachi_sync`, `40 4 * * *` UTC (06:40 iarna, la 20 de minute după FleetLink), într-o migrare separată care
  refuză dacă nu există o rulare manuală `hitachi` reușită (ca 20270302b).
* Ecran: butonul FleetLink primește furnizorul ca proprietate → două butoane („Sincronizează FleetLink”, „Sincronizează Hitachi”),
  fiecare cu jurnalul lui (filtru pe `furnizor`).

## De ce nu celelalte variante

* **Tabele și funcții separate pentru Hitachi** (copie): zero atingere pe FleetLink, dar dublează ~400 de rânduri de SQL de judecată
  (L19: o singură definiție) și dublează review-ul; orice corectură ulterioară trebuie făcută de două ori.
* **Hitachi prin funcțiile FleetLink, fără coloana `furnizor`**: zero migrare pentru tabele, dar orele Hitachi ar apărea în jurnal și
  în telemetrie ca „FleetLink” (proveniență falsă), iar secretele și programarea n-ar mai fi separate.

## Ordinea de lucru

1. Datele de acces + documentația + confirmarea eligibilității de la importator (după poze).
2. Credențialele în fișierul local de secrete al serverului (coordonatoarea, cu acordul owner-ului); o citire de probă, doar citire,
   care raportează DOAR structura răspunsului (autentificare, format, ce câmp poartă seria, fusul orar), fără date în repo.
3. Cod: migrarea + revenirea + testul PGlite extins (ambii furnizori, unicitatea pe furnizor, garda pe ambele surse, revenirea),
   refactorizarea edge cu testele FleetLink neschimbate, `hitachi-sync`, butonul. Review Jakarinos până la GO.
4. Livrarea (coordonatoarea, cu acordul owner-ului): proba pe clonă → migrare → secrete → publicare → rulare manuală → cron →
   registrul automatizărilor.

Estimare: migrare ~300 de rânduri + revenire, edge ~150 de rânduri mutate + ~80 noi, ecran ~40; review 3–5 runde.
