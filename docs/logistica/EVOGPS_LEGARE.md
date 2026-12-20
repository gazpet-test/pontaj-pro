# EvoGPS: legarea EXACTĂ a trackerelor de utilaje (migrarea 20270306c)

Felia 3 din „km / ore din bord” (docs/logistica/KM_ORE_BORD.md, migrarea 20270306a). Stare: **NEAPLICATĂ**, PR draft.

## Problema

Importul EvoGPS (funcția de mail `import-evogps-gmail` și ecranul „Import KM mașini / ore utilaje”) alegea utilajul după numele trackerului,
aproximativ: număr de înmatriculare „prefix”, potrivire „fuzzy” pe marcă / model. Numele vin tăiate la 25 de caractere, deci:

- „EXCAVATOR HITACHI ZX210 /” a ajuns pe 5 utilaje; „LANSATOR LIEBHERR UT 6248” pe 5 utilaje, 31 de zile pe mai multe deodată;
- același nume, aceeași zi, date diferite pe două utilaje = **două trackere cu același nume** (nu se pot deosebi după nume);
- orele / km-ii unui utilaj ajungeau pe altul.

## Regula nouă

1. **Cheia trackerului = numele EXACT din raportul EvoGPS** (`raw_data.evogps_name`). Exportul nu are alt identificator (nici ID de tracker, nici
   număr separat). Fără nicio normalizare: „PWT LIEBHERR  LGP 714” (două spații) și „PWT LIEBHERR LGP 714” sunt două trackere.
2. **Legătura** (`logistica_evogps_legaturi`): tracker → utilaj pe o perioadă `[de la, până la]` (zile, capete incluse; „până la” gol = în
   continuare), cu dovada scrisă de om și autorul (`auth.uid()`). Un tracker = un singur utilaj într-o zi; un utilaj = un singur tracker într-o zi
   (excludere în BD pe legăturile neanulate). Tracker mutat = legătura veche se închide la ultima zi, cea nouă începe a doua zi. Legătură greșită =
   anulare cu motiv (rămâne în istoric).
3. **Poarta importului** (trigger `trg_telemetrie_evogps_legare`, înaintea scrierii oricărui rând EvoGPS, pe orice cale: funcția de mail, ecranul,
   scriere directă): utilajul rândului = utilajul legăturii trackerului în ziua rândului, **orice ar fi ales importul**. Fără legătură = rândul NU
   se scrie pe niciun utilaj și rămâne **„de legat”** în jurnal.
   Înaintea porții, un trigger separat (`trg_telemetrie_evogps_drept`, cu drepturile apelantului) cere dreptul de import al telemetriei
   (aceeași regulă ca politicile ei INSERT / UPDATE: owner / superadmin / admin_logistica; funcția de mail și RPC-urile migrării trec), ca un
   cont fără drept să nu poată lăsa nici măcar o primire „de legat”.
4. **Jurnalul primirilor** (`logistica_evogps_primiri`): fiecare zi primită (tracker + zi + conținut). Același conținut retrimis = aceeași primire;
   o versiune nouă a zilei o înlocuiește pe cea veche (ca la upsert). Stări: `legat`, `nescrisa`, `de_legat`, `inlocuita`, `nume_dublu`,
   `fara_nume`. „Legat” îl pune doar un trigger AFTER, care rulează numai dacă rândul chiar s-a scris în telemetrie; o scriere oprită (ex.
   `ON CONFLICT DO NOTHING`) rămâne „nescrisa”, iar versiunea curentă rămâne cea din telemetrie.
   Importurile EvoGPS (și legările) se execută una câte una, pe tranzacții întregi (lock exclusiv pe jurnal la primul rând EvoGPS), deci
   două importuri ale aceleiași zile lasă o singură versiune curentă și loturile cu ordine diferită nu se pot bloca reciproc. Un UPDATE direct
   pe un rând legat devine versiunea curentă în jurnal (o relegare ulterioară reia corectura); ziua și trackerul unui rând nu se schimbă prin
   UPDATE. UPDATE-ul ia jurnalul și lock-ul zilei fără așteptare (dacă o legare sau un import al aceleiași zile e în curs: eroare imediată, se
   reîncearcă — fără blocaj circular).
5. **Nume comun**: două conținute diferite ale aceleiași zile pentru același nume, în același import (sau, în istoricul de dinaintea porții, pe
   utilaje diferite) = mai multe trackere cu același nume. Rândurile scrise prin poartă (relegări, corecturi) nu sunt dovadă de nume comun. Ziua se marchează `nume_dublu` și nu contează; legarea pe o perioadă cu asemenea zile e refuzată. Soluția e în
   EvoGPS: nume unic pe tracker (ex. cu numărul de inventar).
6. **Legarea** (`fn_evogps_legatura_adauga`) pune pe utilaj și zilele „de legat” ale perioadei (ultima versiune a fiecărei zile), în aceeași
   operație. **Închiderea / anularea** (`fn_evogps_legatura_inchide`) pun zilele scoase din perioadă înapoi „de legat” (o legare nouă le reia).
   Ambele: doar owner sau admin pe Logistică (aceeași regulă ca FleetLink, `fn_fleetlink_drept`); cheie de idempotență la legare; CAS pe
   sfârșitul perioadei la închidere / anulare.
7. **Km / ore curente** (`v_active_km_ore_bord` de la 20270306a): un rând EvoGPS contează la parcursul de după ultima citire de bord DOAR dacă
   trackerul lui e legat de utilajul rândului în ziua rândului și ziua nu e „nume_dublu”. Vechea regulă (alias / nume pe un singur utilaj /
   potrivire ne-„fuzzy”) dispare. Istoricul nu se mută: rândurile vechi puse pe ghicite rămân, dar contează doar dacă o legare le confirmă.

## Ecrane

- **Logistică → 🔗 Trackere EvoGPS** (lângă importuri și FleetLink): trackerele fără legătură azi sau cu zile de legat (numele exact, zilele,
  zilele cu nume comun, ce ghicise importul — informativ), legăturile (istoric complet), formularele „Leagă…” (utilaj, de la, până la, dovadă),
  „Închide…” (ultima zi), „Anulează…” (motiv). Apare doar după aplicarea migrării.
- **Import KM mașini / ore utilaje**: după aplicare, previzualizarea arată utilajul din legătură („LEGAT”), trackerele „de legat” și numele
  comune; nu mai există alegere manuală de utilaj la import (legarea cere dovadă). Înainte de aplicare, ecranul merge exact ca înainte.

## Ce NU face

- Nicio legare inițială (propunerea e o listă separată, pentru om); nicio corectură de date; nimic șters.
- Funcția de mail `import-evogps-gmail` nu e în repo și nu se schimbă: poarta din BD o acoperă. Contoarele ei din `evogps_imports_log`
  („matched”) rămân cele calculate de ea, nu cele după poartă.

## Fișa de securitate

(a) Conținut extern: doar rândurile EvoGPS pe care importurile le scriau deja. (b) Scrie: trackere (nume), jurnalul primirilor, legături (doar
prin RPC), aceleași rânduri de telemetrie pe care le-ar fi scris importul. Nu trimite nimic, nu atinge bani / drepturi. (c) Trigger-ul porții e
SECURITY DEFINER (scrie jurnalul pe care clienții nu-l pot scrie), fără identitatea apelantului; RPC-urile sunt DEFINER cu `auth.uid()`.
(d) RPC-urile: EXECUTE doar `authenticated`, dreptul verificat în BD (owner / admin pe `logistica` sau `logistica.active`). (e) Legarea e o
decizie a omului (cu dovadă); propunerea automată nu se aplică singură.

## Proba

`node scripts/pglite/test_logistica_evogps_legare_local.mjs` (PGlite, postgres NOSUPERUSER, schelet 20270306a + 20270306c, 20270306a aplicată
ca runnerul): refuzurile preflight-ului, drepturile (anon, viewer, admin_logistica fără intrare explicită, service_role, owner), comportamentul
(poartă, legare + reluare, idempotență, suprapuneri, nume comun în import și în istoric, închidere / anulare, UPDATE-uri, FleetLink neatins,
calea service_role, citirea „sigur”, paritatea JS / BD), revenirea (refuzuri, catalog identic, reaplicare) și mutanți ai migrării.
Concurența import ↔ legare (lock-ul pe jurnal) se probează pe clonă (PGlite are o singură conexiune).
