# Km / ore curente din BORD (TKT-2026-0380, TKT-2026-0413)

Stare: felia 1 = PR draft, migrarea `20270306a` NEAPLICATĂ. Corecturile de date sunt o listă separată, pentru decizia owner-ului.
Garda la salvare (citire suspectă față de valoarea de pe utilaj → confirmare / „de verificat”): [GARDA_SALT_KM.md](GARDA_SALT_KM.md) (20270308b).

## Problema

- Până acum `v_active_km_ore.km_live` / `ore_live` = **maximul** tuturor surselor: valoarea de pe activ, alimentări, fișe de service,
  telemetrie. O singură cifră greșită (o alimentare cu o cifră în plus, un tracker cu alt kilometraj) ține valoarea sus pentru totdeauna.
- Trigger-ul de telemetrie urca `logistica_active.km_actuali` la kilometrajul EvoGPS. Trackerele EvoGPS nu sunt calibrate pe bord
  (diferențe constante de sute până la zeci de mii de km, factori de 1–3 %), deci reviziile apăreau „depășite” deși erau făcute.
- Importul EvoGPS potrivește aproximativ („fuzzy”) numele trackerelor, care vin tăiate; unele nume ajung pe mai multe utilaje.
- Concluzia owner-ului: realul e contorul de **bord** (citit la alimentare / la service / la ajustare); EvoGPS e bun pentru **parcurs**.

## Regula nouă (o singură definiție, în BD)

`km / ore curente = ultima citire de bord sigură + parcursul EvoGPS de după ea`

1. **Citirile de bord** (`v_km_ore_citiri_bord`): alimentări (km / ore la alimentare), fișe de service (km / ore intrare–ieșire),
   ajustări manuale (jurnalul `logistica_active_km_ore_ajustari`, cu data la București), orele cumulate FleetLink. Citirile cu data în
   viitor nu intră.
2. **Care citiri sunt sigure**: segmentul de la ultima ajustare manuală încolo (cel mult ultimele 60 de citiri). În segment se caută cel
   mai „greu” șir de citiri care se potrivesc două câte două, în ordine:
   - două citiri se potrivesc dacă a doua nu scade cu mai mult de 2.000 km / 200 h și nu crește cu mai mult de 1.000 km / 24 h pe zi;
   - o citire care crește față de cea dinainte valorează 1; una **egală** valorează 0,1 (utilajul oprit e valid, dar o umplutură repetată
     — 1234, 1234, 1234 — nu întrece un șir real); ajustarea manuală pornește cu 2 (verificată de om), fără să fie obligatorie;
   - la egalitate câștigă șirul care se termină cu valoarea mai mare (greșelile sunt aproape mereu în jos), apoi cel mai recent;
   - restul citirilor din segment = **respinse** (de verificat de un om); cele dinaintea segmentului = istoric nejudecat.
3. **Ancora** = capătul șirului ales. Fără ancoră (ex. două citiri care se contrazic) → se păstrează vechiul maxim al surselor.
4. **Parcursul EvoGPS** (`v_active_km_ore_bord`) = suma zilelor de DUPĂ ziua ancorei (km: `total_km_zi`; ore: orele de motor ale zilei),
   doar din rândurile sigure: numele trackerului e legat explicit de utilaj (`evogps_alias`), sau numele nu apare pe niciun alt utilaj și
   potrivirea nu a fost „fuzzy”. Zilele imposibile (peste 1.000 km / 24 h) nu se adună. Rândurile lăsate deoparte se numără.
5. **Pragurile**: `fn_km_ore_praguri()` = aceleași valori ca `PRAG_CITIRI` din `src/lib/citiriBord.js` (paritate testată).

`v_active_km_ore` își păstrează exact cele 12 coloane; doar `km_live` / `ore_live` se calculează altfel. Alertele de revizie
(`v_logistica_alerte_globale`), service-ul pe trepte (`v_ment_trepte_stare`) și ecranul Service citesc automat noua valoare.
Trigger-ul de telemetrie nu mai scrie `km_actuali` (orele EvoGPS / FleetLink în `ore_actuale_evogps` rămân ca înainte). Istoricul
EvoGPS nu se șterge și nu se modifică.

## Ajustarea manuală

- Jurnalul `logistica_active_km_ore_ajustari` devine sursă de calcul. Trigger-ul `trg_km_ore_ajustare_aplica` (SECURITY INVOKER, cu
  drepturile celui care salvează) scrie km / ore pe utilaj în aceeași instrucțiune cu rândul din jurnal: dacă utilajul refuză valoarea,
  nici jurnalul nu se salvează. Zecimalele se refuză; ajustarea la 0 (contor înlocuit) e o citire. Ajustările din aceeași zi se
  ordonează după ora salvării.
- Ecranul (Logistică și fișa de service) află întâi ce regulă e activă pe server: după migrare salvează DOAR rândul din jurnal (fără al
  doilea UPDATE), iar orice valoare introdusă e o citire de bord, chiar egală cu cea de pe utilaj; înainte de migrare rămâne totul ca acum.
  O singură salvare odată (butonul blocat înaintea primei cereri).

## Ecran

- Fișa de service arată sub titlu sursa: „KM: bord 225.815 km (alimentarea #… din 16.12.2026) + 318 km EvoGPS de după”, câte zile
  EvoGPS au fost lăsate deoparte și câte citiri de bord sunt respinse (de verificat).
- Dacă ajustarea schimbă valoarea AFIȘATĂ (din bord sau, fără ancoră, maximul surselor) cu mai mult de 2.000 km / 200 h, omul confirmă un
  mesaj care spune că ajustarea devine noua bază.

## Limite cunoscute

- Două greșeli în sus, la rând și egale cu un șir real ca greutate, pot câștiga până la a doua citire bună (se vede la „respinse”).
- Contorul schimbat (bord înlocuit, contor de ore nou) = citirile noi apar respinse până la o ajustare manuală.
- Parcursul EvoGPS lipsește pentru zilele fără rând de telemetrie sau cu tracker nesigur (valoarea e atunci mai mică, nu mai mare).
- Utilajele potrivite azi „fuzzy” (excavatoare, lansatoare, buldozere) nu primesc parcurs EvoGPS până la legarea exactă (felia 3).

## Felii

1. **Felia 1 (acest PR)**: regula în BD (migrarea `20270306a` + revenirea), sursa afișată în Service, ajustarea manuală pe regula nouă,
   proba PGlite (`scripts/pglite/test_logistica_km_ore_bord_local.mjs`), teste vitest pentru ecran.
2. **Felia 2**: restul ecranelor citesc valoarea curentă din `v_active_km_ore` în loc de `km_actuali` (lista din Logistică, Șantiere,
   pagina QR a utilajului și funcția edge a paginii QR, care calculează și ea service-ul din `km_actuali`); alerta de anomalie de la
   alimentare compară cu valoarea curentă, nu cu `km_actuali` (azi dă „regres” fals când `km_actuali` a fost urcat de EvoGPS).
3. **Felia 3**: legarea EvoGPS exactă: identificatorul trackerului din export (nu numele tăiat), `evogps_alias` completat pentru
   trackerele azi ambigue, fără potrivire „fuzzy” la import; funcția de import automat din Gmail adusă în repo (azi nu e versionată).
4. **Felia 4**: corecturile de date (lista din raport), aplicate doar după „da”-ul owner-ului, cu copie înainte.

## Probă

`npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_km_ore_bord_local.mjs`
(t0 aplicare / refuzuri, t1 drepturi, t2 calcul pe 32 de active de probă + trigger-ul jurnalului ca utilizator obișnuit, t3 revenire, t4 mutanți prinși de comportament). Pe clona bazei: același
fișier prin runner, apoi revenirea și reaplicarea (o face sesiunea coordonatoare).
