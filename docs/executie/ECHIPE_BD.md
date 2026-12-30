# Execuție → proiect → fila „Echipe”: baza de date (PR 2)

Stare: **migrarea `20270328a_executie_plan_echipe` e NEAPLICATĂ.** Se aplică doar prin runner-ul oficial (`scripts/livrare_migrare.sh`), după proba pe clonă, review și „da”-ul owner-ului. Ecranul (PR #1559 + #1561, deja în `main`) lucrează azi în mod simulare. Când migrarea e aplicată, ecranul trimite exact `diferente()` din `src/echipePlan/echipePlanLogica.js`, iar serverul o aplică după aceleași reguli ca `aplicaDiferente()`. Legarea ecranului de aceste funcții (PR 3): `src/echipePlan/echipePlanServer.js`, descrisă în `ECHIPE_PLANIFICARE_SPEC.md`, secțiunea „Salvarea (PR 3)”.

Fișiere:

| Ce | Unde |
|---|---|
| Migrarea | `supabase/migrations/20270328a_executie_plan_echipe.sql` (versiunea 20270328100000) |
| Revenirea | `supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql` (20270328100001; refuză dacă există orice plan salvat) |
| Testul static | `supabase/tests/20270328a_executie_plan_echipe.test.js` (vitest) |
| Proba locală | `supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs` (PGlite, secțiunile t0, t1, t2, t4, t5, t6; logica ecranului din `src/echipePlan`) |
| Schema sintetică | `supabase/tests/20270328a_executie_plan_echipe_schelet.sql` (doar pentru PGlite) |
| Proba pe clonă | `supabase/tests/20270328a_executie_plan_echipe_clona.sql` (o tranzacție anulată, scenariile S0–S9) |
| Concurența pe clonă | `supabase/tests/20270328a_executie_plan_echipe_concurenta.sh` (două sesiuni; C1–C5, C11, C12 nimic comis, C6–C10 doar cu `PROBA_328_COMITE=da`) |

## 1. Decizii

Toate deciziile 1–8 sunt pe **varianta A** (decizia owner-ului din 30.12.2026: „varianta A peste tot, implicite”). Owner-ul le poate schimba. Fiecare schimbare e o migrare nouă, separată.

1. **Între proiecte: avertisment, nu blocare.** Răspunsul spune „planificat și pe alt proiect”. Numele proiectului apare doar dacă utilizatorul are drept de citire pe el. În același proiect, un om sau un utilaj apare cel mult o dată pe zi (constrângere în baza de date, pe orice cale).
2. **Concediul, service-ul, ITP-ul, autorizația și angajarea sunt avertismente, nu blocări.** Datele lipsă sau necitibile dau nivelul „necunoscut” (de exemplu un utilaj fără niciun document ITP), nu „valabil”.
3. **Autorizațiile:** orice autorizație neînlocuită care expiră dă semnal, fără legătură cu tipul lucrării. Expirările mai vechi de un an nu se mai semnalează.
4. **Cererile de concediu încă neaprobate de HR** apar ca `concediu_cerut`.
5. **Alocările vechi** (fila Șantiere, panoul Logistică) rămân independente de plan. Planul NU le scrie și NU are trigger-e spre `executie_alocari_personal`, `logistica_alocari`, pontaj, instruiri, diurne sau alimentări.
6. **Un om, un utilaj sau un proiect care apare într-un plan nu se mai poate șterge fizic** (cheile străine sunt simple). Dezactivarea rămâne posibilă.
7. **Orizontul** e de cel mult un an înainte (`luni ≤ azi + 371 de zile`). Jurnalul se păstrează nelimitat.
8. **Redenumirea la mijlocul săptămânii:** numele nou se vede pe toată săptămâna, inclusiv pe zilele trecute. Numele echipei aparține săptămânii, nu zilei. **Sarcina** zilelor trecute rămâne însă cea veche: serverul o fixează automat (§4.3).

Reguli de bază (din brief, nu din opțiuni):

- Disponibilitatea întoarce doar verdictul și perioada. Nu întoarce tipul sau motivul concediului, date medicale, CNP, salarii, documente, numere de autorizații sau URL-uri.
- Listele întorc verdictul de pontaj (prezent / absent), fără codul absenței. Întorc ultima alimentare pe șantier, fără litri, prețuri, carduri sau șoferi.
- Drepturile folosesc `fn_executie_nod_drept`, neschimbată: citirea pe proiect îți arată planul, scrierea pe proiect îți permite să-l modifici. Niciun drept nou.
- Zilele de dinainte de azi (ora României) nu se mai modifică, iar o săptămână încheiată nu se mai salvează.

## 2. Tabelele

| Tabel | Rol | Chei |
|---|---|---|
| `executie_plan_saptamani` | antetul săptămânii: proiect + luni + **versiune** + `preluat_din` (duminica din care s-a preluat la prima salvare) | UNIQUE (proiect, luni); luni = zi de luni; un rând comis are versiunea ≥ 1 |
| `executie_plan_echipe` | echipele săptămânii: `denumire` (1–60, unică pe forma canonică, „Nealocați” rezervat), `ordine`, sarcina `{tip, valoare}` (`tronson` / `activitate` / `text`, ≤ 200), `prima_zi`, bifa `completa` + `completa_de` / `completa_la` | FK compus spre săptămână (id, proiect, luni) |
| `executie_plan_echipe_zile` | sarcina unei echipe într-o zi TRECUTĂ, fixată de server (§4.3) | PK (echipa, data) |
| `executie_plan_alocari` | un om (`employee_id`) SAU un utilaj (`active_id`) într-o zi: `echipa_id` = echipa care se VEDE, `echipa_baza_id` = echipa de BAZĂ (care se preia mai departe); NULL = „Nealocați”; diferite = excepție „doar ziua” | unic (proiect, data, om) și (proiect, data, utilaj) |
| `executie_plan_operatii` | cheia fiecărei cereri (autor + cheie, amprenta sha256 a cererii, rezultatul) | UNIQUE (autor, cheie); doar adăugare; fără niciun drept pentru clienți |
| `executie_plan_jurnal` | ce s-a schimbat la fiecare salvare (id-uri, zile, echipe, sarcini; fără nume de persoane): `preluare`, `echipe` = `{noi, dizolvate, redenumite, sarcini, complete}`, `mutari`, `sarcini_zi` = `{fixate, sterse}` | doar adăugare |

Toate tabelele au RLS. `authenticated` are doar SELECT, pe 5 tabele (nu pe operații), prin politica `fn_executie_nod_drept(proiect_id, false)`. Nimeni (nici `service_role`) nu are INSERT / UPDATE / DELETE: scrierea trece doar prin RPC. Jurnalul și operațiile sunt doar-adăugare pentru orice rol (trigger, `PLAN_JURNAL_IMUABIL`).

## 3. RPC-urile

| Funcție | Cine | Ce face |
|---|---|---|
| `fn_executie_plan_citeste(p_proiect bigint, p_luni date, p_resurse jsonb default null)` | citire pe proiect | planul săptămânii (salvat sau preluat), disponibilitatea și listele; **nu scrie nimic** |
| `fn_executie_plan_salveaza_lot(p_cerere jsonb)` | scriere pe proiect | aplică diferența față de planul citit, atomic; prima salvare materializează preluarea |

Ambele sunt `SECURITY DEFINER` cu `search_path = public, pg_temp`. Identitatea vine doar din `auth.uid()` (niciun parametru de utilizator), iar EXECUTE e acordat doar lui `authenticated`. Copierea unei săptămâni nu mai există: echipele trec singure de pe o zi pe alta (§4.2). Salvarea are `lock_timeout = 1 s`. Dacă săptămâna e salvată chiar atunci de altcineva, primești refuzul curat `PLAN_OCUPAT` (HTTP 409) și nu se scrie nimic.

```js
const { data, error } = await supabase.rpc('fn_executie_plan_salveaza_lot', { p_cerere: cerere })
// error.code = SQLSTATE ('PT409', 'PT422', 'PT400', '42501'); error.hint = codul stabil (PLAN_*); error.details = JSON (text) sau null;
// error.message = mesajul în română, pentru om
```

## 4. Contractul JSON

Datele sunt șiruri `AAAA-LL-ZZ`. Id-urile din baza de date sunt numere. În diferențe, id-urile echipelor sunt șiruri: un id existent scris cu cifre sau unul nou al ecranului (`n1`, `n2`…). Cheile obiectelor sunt EXACT cele de mai jos: o cheie în plus sau una lipsă e refuz de formă.

### 4.1 Citirea

```js
supabase.rpc('fn_executie_plan_citeste', {
  p_proiect: 12, p_luni: '2027-02-08',
  p_resurse: { employee_ids: [101, 102], active_ids: [7] }   // opțional: candidații (cel mult 1.000 din fiecare)
})
```

Răspuns:

```json
{
  "ok": true, "azi": "2027-02-03", "poate_scrie": true,
  "stare": {
    "proiect_id": 12, "luni": "2027-02-08", "saptamana_id": null, "versiune": 0, "modificat_la": null,
    "preluat_din": "2027-02-07", "sursa": { "zi": "2027-02-07", "versiune": 9 },
    "echipe": [
      { "id": 901, "nume": "Echipa sudură", "sarcina": { "tip": "tronson", "valoare": "T3" }, "ordine": 0, "prima_zi": "2027-02-08",
        "completa": false, "completa_de": null, "completa_de_nume": null, "completa_la": null, "zile": [] }
    ],
    "alocari": [
      { "data": "2027-02-08", "employee_id": 101, "ordine": 0, "echipa_id": 901, "echipa_baza_id": 901 },
      { "data": "2027-02-08", "active_id": 7, "ordine": 1, "echipa_id": 901, "echipa_baza_id": 901 }
    ]
  },
  "disponibilitate": [
    { "resursa": "persoana", "id": 101, "tip": "concediu", "nivel": "avertisment", "de_la": "2027-02-09", "pana_la": "2027-02-12" },
    { "resursa": "persoana", "id": 102, "tip": "alt_proiect", "nivel": "avertisment", "de_la": "2027-02-08", "pana_la": "2027-02-08",
      "proiecte": [ { "id": 15, "nume": "…" } ], "si_altele": false },
    { "resursa": "utilaj", "id": 7, "tip": "itp", "nivel": "necunoscut", "de_la": null, "pana_la": null }
  ],
  "pontaj": { "stare": "ok", "fereastra_zile": 45, "referinte": { "2027-02-08": "2027-02-05", "…": "…" },
              "ultima_zi_cu_prezenti": "2027-02-05", "zile": { "2027-02-05": { "prezenti": [101, 102], "absenti": [103] } } },
  "alimentari": { "stare": "ok", "fereastra_alt_santier_zile": 60, "zile_cu_alimentari": ["2027-02-04"],
                  "active": [ { "active_id": 7, "ultima_aici": "2027-02-04", "alt_santier": false } ] }
}
```

- **Săptămâna salvată:** `saptamana_id` și `versiune ≥ 1` sunt completate, iar `sursa` e `null`. `preluat_din` arată ziua din care a pornit la prima salvare (sau `null`).
- **Săptămâna fără plan propriu:** `versiune: 0`. Dacă proiectul are o săptămână salvată înainte, planul se citește **preluat** (§4.2): `sursa` = `{zi, versiune}` și `preluat_din` = aceeași zi. Altfel `sursa: null` și `echipe: []`.
- Echipele vin ordonate după `ordine`, apoi `id`. Alocările vin după dată, apoi `ordine` (locul resursei în plan, același pe toată săptămâna).
- `prima_zi`: înaintea ei echipa nu există. Echipa creată azi într-o săptămână începută începe azi.
- `zile` = sarcinile fixate pe zilele trecute. **Sarcina efectivă** într-o zi = sarcina fixată pe ziua respectivă, dacă există, altfel sarcina săptămânii.
- `completa_de_nume` = numele contului care a bifat (`profiles.name`), doar când bifa e pusă.
- `poate_scrie` = dreptul de scriere pe proiect. Zilele `< azi` se afișează doar de citit.
- `disponibilitate` cuprinde resursele din plan (inclusiv cele preluate) plus candidații din `p_resurse`. Conține doar semnale: o resursă fără semnal nu apare.

| `tip` | Resursa | Când | `de_la` / `pana_la` |
|---|---|---|---|
| `alt_proiect` | om / utilaj | în aceeași zi e în planul EFECTIV (salvat sau preluat) al altui proiect | ziua; `proiecte` = doar cele pe care utilizatorul le poate citi; `si_altele: true` = mai e pe un proiect pe care nu-l vede |
| `concediu` | om | cerere de concediu aprobată care atinge săptămâna | perioada cererii |
| `concediu_cerut` | om | cerere depusă / aprobată de manager, neaprobată încă de HR | perioada cererii |
| `angajare` | om | inactiv; angajat după luni; contract încetat înainte de duminică | null / ziua dinaintea angajării / ziua de după încetare |
| `autorizatie` | om | o autorizație neînlocuită expiră înainte de duminică (nu mai veche de un an) | ziua de după prima expirare |
| `utilaj_stare` | utilaj | nu e „Functional”, e vândut sau în deep sleep (stare necunoscută = `necunoscut`) | null / null |
| `comodat` | utilaj | comodatul se termină înainte de duminică | ziua de după sfârșit |
| `service` | utilaj | fișă de service în lucru sau programată în săptămână | ziua fișei / null (durata nu se știe) |
| `itp` | utilaj | ITP-ul expiră înainte de duminică; fără niciun document ITP = `necunoscut` | ziua de după expirare / null |

`nivel` poate fi `avertisment` sau `necunoscut`. Niciun semnal nu blochează salvarea.

**Listele ecranului** (pe șantierul proiectului, `executie_proiecte.site_id`; doar citire):

- **`pontaj`** urmează aceeași regulă ca instruirile zilnice. Norma goală înseamnă prezent; un cod de absență înseamnă absent (codul NU se întoarce); un om și prezent, și absent în aceeași zi e prezent.
  - Pentru fiecare zi a săptămânii, `referinte[zi]` = ultima zi ANTERIOARĂ cu oameni prezenți, în cele 45 de zile dinainte. Zilele cu doar absențe se sar, deci weekendul și sărbătorile trec de la sine.
  - `zile[d]` = `{prezenti, absenti}` pentru zilele săptămânii cu pontaj și pentru zilele de referință. Prezenții vin în ordinea pontării.
  - „Nepontat” = nici prezent, nici absent; îl deduce ecranul.
  - **Salvarea NU refuză oamenii nepontați**: verdictul e doar informativ.
- **`alimentari`**: pentru fiecare utilaj alimentat pe șantier și pentru fiecare utilaj cerut, `ultima_aici` = ultima alimentare PE ACEST ȘANTIER (până duminică).
  - `alt_santier: true` = a fost alimentat mai recent pe alt șantier sau fără șantier, în ultimele 60 de zile până duminică.
  - `zile_cu_alimentari` = ultimele 10 zile cu alimentări pe șantier.
  - Fără litri, prețuri, carduri sau șoferi.
- **Proiect fără șantier:** `{ "stare": "fara_santier" }` la ambele liste.

### 4.2 Preluarea din zi în zi (decizia owner-ului 30.12.2026)

- O săptămână fără plan propriu se **citește** ca preluată din ultima zi planificată a proiectului, adică duminica ultimei săptămâni salvate dinaintea ei, oricât de departe ar fi (weekend, sărbători, o lună fără plan). Se preiau:
  - aceleași echipe, în aceeași ordine, cu aceleași nume și sarcini, cu `prima_zi` = luni;
  - membrii din **componenta de bază** a duminicii, aceiași în toate cele 7 zile.
- **Nu se preiau** excepțiile „doar ziua” (`echipa_id ≠ echipa_baza_id`), bifa „echipă completă” și sarcinile fixate pe zile.
- Echipele preluate au, la citire, **id-urile echipelor din săptămâna-sursă**. Ecranul le folosește ca atare în diferențe.
- **Citirea nu scrie nimic.**
- **Prima salvare** (`versiune: 0`) materializează preluarea atomic, în aceeași tranzacție cu modificările:
  - serverul verifică întâi că sursa e cea văzută de ecran (`sursa` din cerere = `stare.sursa` din citire); altfel `PLAN_VERSIUNE`, nimic scris;
  - apoi creează echipele noi și membrii, scrie `preluat_din` și aplică diferențele, cu id-urile sursei traduse în id-urile noi.
  - Răspunsul dă `echipe_preluate: { "<id sursă>": <id nou> }`.
  - O salvare fără nicio diferență, pe o săptămână preluată, o materializează doar (versiunea 1).
- Ce schimbi azi nu atinge zilele trecute: săptămânile salvate rămân cum sunt. O săptămână deja salvată nu se mai re-preia când se schimbă sursa.

### 4.3 Salvarea

```json
{
  "proiect_id": 12, "luni": "2027-02-08", "versiune": 0, "cheie": "3f0c1e9a-6b2d-4c41-9d3e-1a2b3c4d5e6f",
  "sursa": { "zi": "2027-02-07", "versiune": 9 },
  "diferente": {
    "echipeNoi": [ { "id": "n1", "nume": "Echipa nouă", "sarcina": null } ],
    "echipeDizolvate": [],
    "redenumite": [ { "id": "901", "de": "Echipa sudură", "la": "Sudură T3" } ],
    "sarcini": [],
    "complete": [ { "id": "901", "de": false, "la": true } ],
    "mutari": [ { "cheie": "o:101", "zi": "2027-02-08", "de": "901", "la": "n1", "deBaza": "901", "laBaza": "n1", "exceptie": false } ],
    "gol": false
  }
}
```

- `diferente` = **exact** ieșirea lui `diferente(planCitit, planNou)` din `src/echipePlan/echipePlanLogica.js`. Serverul aplică aceleași reguli și aceleași refuzuri ca `aplicaDiferente()`, plus regulile proprii de mai jos. Proba locală (PGlite, t1) rulează aceleași secvențe prin JS și prin RPC și compară rezultatul.
- `versiune` = versiunea citită (0 = săptămână fără plan propriu). Dacă altcineva a salvat între timp: `PLAN_VERSIUNE` (409), nimic scris. Ecranul recitește și îi arată omului diferența.
- `sursa` = `stare.sursa` exact cum a venit la citire. E `null` pentru o săptămână salvată.
- `cheie` = UUID scris cu litere mici, **unul pe intenție**, generat ÎNAINTE de primul `await` și păstrat până la un rezultat dovedit.
  - Retrimiterea cu aceeași cheie și același conținut întoarce rezultatul primei salvări, cu `deja: true`, chiar dacă versiunea a crescut între timp.
  - Aceeași cheie cu alt conținut dă `PLAN_CHEIE_ALT_CONTINUT`.
  - O eroare de rețea înseamnă „necunoscut”: se retrimite identic.
- **Mutările:** `cheie` = `o:<employee_id>`, `u:<active_id>` (utilaj) sau `m:<active_id>` (mașină). `de` / `deBaza` = starea citită a resursei în acea zi (`null` = Nealocați), iar `la` / `laBaza` = starea nouă. `exceptie` = `la ≠ laBaza`. O mutare care nu pornește din planul citit dă `PLAN_DIFERENTA_INVALIDA`. Limite:
  - o resursă are cel mult o mutare pe zi;
  - cel mult 2.100 de mutări pe cerere;
  - zilele `< azi` nu se mută (`PLAN_ZI_TRECUTA`).
- **Echipele:**
  - cel mult 40;
  - numele unic pe forma canonică (fără diacritice, litere mici), verificat pe numele finale. O redenumire „în cruce” (A ↔ B) trece în aceeași salvare. Tot așa trece o echipă nouă care ia numele unei echipe redenumite sau dizolvate în aceeași salvare;
  - o echipă dizolvată nu mai poate avea pe nimeni, nici în zilele trecute (`PLAN_DIZOLVARE_INCOMPLETA`);
  - o echipă nouă creată în săptămâna curentă începe azi (`prima_zi`).
- **Sarcina schimbată la mijlocul săptămânii** (decizia 8 = A): serverul fixează singur sarcina veche pe zilele trecute ale echipei (`zile` la citire, `sarcini_zi.fixate` în jurnal). Ecranul trimite doar `sarcini: [{id, de, la}]`.
- **Bifa „echipă completă”** (contractul din #1561, decizia owner-ului 30.12.2026):
  - Bifa aparține săptămânii și nu se preia.
  - O echipă **schimbată** în această salvare își pierde bifa. Schimbată = `echipeSchimbate()`: redenumită, cu sarcina schimbată sau cu o mutare cu `de ≠ la` care pleacă din ea sau intră în ea. O mutare doar pe componenta de bază (`de = la`) nu o schimbă.
  - După asta se aplică intrările din `complete`, unde `de` trebuie să fie starea citită (false pentru echipele noi). O intrare cu `de = la` e permisă doar ca `{true, true}` pe o echipă schimbată, adică „rebifată după schimbare”; altfel `PLAN_ECHIPA_INVALIDA`.
  - Cine și când pune serverul (`auth.uid()`, ora serverului), doar la o intrare explicită care bifează. O bifă păstrată își păstrează cine / când.
  - Jurnalul notează `complete: [{id, de, la, explicit}]`, unde `explicit: false` = scoasă de server.

Răspuns (succes), urmat de tot răspunsul citirii (`azi`, `poate_scrie`, `stare`, `disponibilitate`, `pontaj`, `alimentari`):

```json
{
  "ok": true, "deja": false, "proiect_id": 12, "luni": "2027-02-08", "saptamana_id": 345, "versiune": 1,
  "echipe_noi": { "n1": 902 }, "echipe_preluate": { "901": 950 }, "preluat_din": "2027-02-07",
  "modificari": { "materializata": true, "alocari_preluate": 35, "echipe_noi": 1, "echipe_dizolvate": 0, "echipe_redenumite": 1,
                  "sarcini": 0, "sarcini_zi_fixate": 0, "mutari": 1, "complete_puse": 1, "complete_scoase": 0 }
}
```

Versiunea crește doar la materializare sau când s-a schimbat ceva. O cerere fără nicio schimbare, pe o săptămână salvată, trece fără să crească versiunea.

## 5. Refuzurile (codul stabil e în `error.hint`)

| HINT | SQLSTATE (HTTP) | Când | Ce face ecranul |
|---|---|---|---|
| `PLAN_FARA_CONT` | 42501 (401/403) | fără utilizator logat | relogare |
| `PLAN_FARA_DREPT` | 42501 (403) | fără drept pe proiect (citire / scriere); proiect inexistent = același refuz | mesaj, fără reîncercare |
| `PLAN_CERERE_INVALIDA` | PT400 (400) | forma cererii (chei, proiect, versiune, cheie, sursa, diferente, `gol`) | eroare de program, nimic scris |
| `PLAN_LUNI_INVALIDA` | PT400 (400) | `luni` lipsă sau nu e zi de luni | idem |
| `PLAN_IZOLARE` | PT400 (400) | salvare într-o tranzacție REPEATABLE READ / SERIALIZABLE (doar READ COMMITTED, implicitul aplicației) | eroare de program, nimic scris |
| `PLAN_RESURSE_INVALIDE` | PT400 (400) | `p_resurse` greșit la citire | idem |
| `PLAN_PREA_MULTE_ECHIPE` | PT400 / PT422 | peste 40 de echipe (în cerere / după salvare) | mesaj |
| `PLAN_ECHIPA_INVALIDA` | PT400 (400) | forma unei echipe sau a unei schimbări de echipă; bifa `de = la` în afara rebifării | eroare de program |
| `PLAN_ECHIPA_DUBLA` | PT400 (400) | aceeași echipă de două ori într-o listă; o echipă nouă cu id-ul unei existente | eroare de program |
| `PLAN_MUTARE_INVALIDA` | PT400 (400) | forma unei mutări (resursa, ziua din săptămână, echipele, `exceptie`) | eroare de program |
| `PLAN_MUTARE_DUBLA` | PT400 (400) | aceeași resursă are două mutări în aceeași zi (`u:` și `m:` = același utilaj); `details.dubluri` | eroare de program |
| `PLAN_EXCEPTIE_CONTRADICTORIE` | PT400 (400) | `exceptie` ≠ (`la` ≠ `laBaza`) | eroare de program |
| `PLAN_PREA_MULTE_MUTARI` | PT400 (400) | peste 2.100 de mutări; `details.mutari` | mesaj |
| `PLAN_DIFERENTA_INVALIDA` | PT409 (409) | diferența nu pornește din planul salvat (echipă, nume, sarcină, bifă, `de` / `deBaza`, echipa-țintă) | recitește, nimic scris |
| `PLAN_NUME_DUBLU` | PT422 (422) | două echipe ar avea același nume; `details.nume` | mesaj |
| `PLAN_DIZOLVARE_INCOMPLETA` | PT422 (422) | o echipă dizolvată mai are oameni / utilaje (și în zilele trecute) | mesaj |
| `PLAN_RESURSA_NECUNOSCUTA` | PT422 (422) | om / utilaj inexistent; `details.employee_ids` / `active_ids` | recitește listele |
| `PLAN_ZI_TRECUTA` | PT422 (422) | o mutare pe o zi < azi; `details.azi` | ia ziua din `details.azi`, arată schimbările rămase pe zilele trecute (omul renunță la ele și salvează restul) sau recitește |
| `PLAN_SAPTAMANA_TRECUTA` | PT422 (422) | săptămâna s-a încheiat; `details.azi` | doar citire |
| `PLAN_PREA_DEPARTE` | PT422 (422) | peste un an înainte | mesaj |
| `PLAN_VERSIUNE` | PT409 (409) | altcineva a salvat între timp sau sursa preluării s-a schimbat; `details` = versiunea / sursa curentă și trimisă | recitește, arată diferența, nimic scris |
| `PLAN_CHEIE_ALT_CONTINUT` | PT409 (409) | aceeași cheie, alt conținut | cheie nouă doar după recitire |
| `PLAN_OCUPAT` | PT409 (409) | salvată chiar acum de altcineva (așteptare > 1 s / blocaj) | reîncearcă după câteva secunde cu ACEEAȘI cheie |
| `PLAN_JURNAL_IMUABIL` | 42501 | orice UPDATE / DELETE / TRUNCATE pe jurnal / operații (și pentru administrator) | — |

Toate refuzurile au loc ÎNAINTE de orice scriere sau anulează tot apelul: un refuz înseamnă că nu s-a scris nimic. Orice altă eroare (rețea, 500) înseamnă rezultat necunoscut, deci retrimitere identică, cu aceeași cheie.

## 6. Ordinea lock-urilor (o singură cale de scriere)

Ordinea pe care o urmează orice salvare:

0. nivelul de izolare: doar READ COMMITTED (implicitul aplicației). Altfel apare refuzul `PLAN_IZOLARE`, înaintea oricărui lacăt;
1. lacătul consultativ pe (autor, cheie);
2. doar la prima salvare (antetul săptămânii nu există încă, comis): lacătul consultativ pe PROIECT;
3. rândul săptămânii-țintă (INSERT … ON CONFLICT DO NOTHING, apoi FOR UPDATE; CAS pe versiune);
4. doar la materializare: alegerea sursei, apoi rândul săptămânii-sursă, FOR SHARE (o săptămână ANTERIOARĂ, deja comisă);
5. echipe, sarcini pe zi, alocări, echipe dizolvate, bifa;
6. versiunea, operația, jurnalul.

Primele salvări ale unui proiect se fac pe rând. Sunt singurele care adaugă o săptămână salvată, deci singurele care pot schimba de unde se preia.
- Alegerea sursei vine după lacăt, într-o instrucțiune nouă. La READ COMMITTED, asta înseamnă o fotografie nouă a datelor: vede orice săptămână comisă înainte (refuz `PLAN_VERSIUNE` dacă sursa s-a schimbat), iar una nouă nu se poate comite până la COMMIT.
- Salvările săptămânilor deja salvate nu iau lacătul pe proiect, deci merg în paralel.

**Contractul: o salvare pe tranzacție** (prin PostgREST, o cerere = o tranzacție). Atunci nu se poate închide niciun ciclu:
- o tranzacție ține cel mult lacătul pe proiect, un FOR UPDATE pe o săptămână (ținta) și un FOR SHARE pe o săptămână mai veche, deja comisă;
- cine așteaptă lacătul pe proiect nu ține niciun antet;
- cine îl ține așteaptă doar antetul propriei ținte sau sursa, pe care le poate ține doar o salvare a unei săptămâni deja comise, care nu cere lacătul.

Mai multe salvări în aceeași tranzacție ies din contract: se pot aștepta reciproc pe antete. Detecția de blocaj sau limita de 1 s le încheie cu `PLAN_OCUPAT`, iar apelul refuzat nu scrie nimic.

Ce așteaptă o a doua salvare:

- a doua primă salvare din același proiect (aceeași săptămână sau alta): lacătul pe proiect (`advisory`);
- antetul existent deja (o săptămână salvată): rândul lui (`transactionid` / `tuple`);
- aceeași cheie: lacătul consultativ (`advisory`);
- o materializare cât sursa e blocată de o salvare a ei: FOR SHARE.

În toate cazurile, după 1 s primești `PLAN_OCUPAT`. După COMMIT-ul primei salvări, CAS-ul dă `PLAN_VERSIUNE`.

## 7. Probe și ce nu e încă dovedit

Dovedit local, fără bază reală:

- **PGlite** (PostgreSQL 17 în proces, schemă sintetică tip Supabase, date sintetice):
  - aplicarea, refuzurile la aplicare, revenirea → catalog identic → re-aplicarea;
  - amprenta comună migrare / revenire (structura + securitatea);
  - **aceleași secvențe prin `aplicaDiferente()` și prin RPC dau același plan** (t1, peste 180 de verificări): preluare peste weekend, sărbători, săptămână nouă și lună fără plan, excepții, bifa (auto-scoasă, rebifată, mutare doar pe bază), zile trecute, redenumire în cruce, refuzuri identice;
  - timpi pe volume sintetice (t2: 200 de utilaje, 100 de oameni pe zi, 12 luni de pontaj și alimentări): citirea completă și salvarea a 2.100 de mutări, în zeci până la câteva sute de ms pe PGlite;
  - matricea de drepturi;
  - mutanți ai migrării prinși (t5);
  - proba pentru clonă rulată pe PGlite (t6), care trece și prinde 12 mutanți.
- **Static** (vitest): forma pentru runner, amprentele (corpuri + structură), postcondițiile exacte, drepturile, regulile citite din text, contractul cu `echipePlanLogica.js`, codurile documentate.

De făcut pe clonă (coordonatoarea), în ordine:

1. aplicare;
2. proba pe clonă;
3. concurența (C1–C5, C11, C12);
4. revenire;
5. re-aplicare;
6. proba pe clonă din nou.

Opțional, pe o clonă **de unică folosință**: concurența cu `PROBA_328_COMITE=da` (C6–C10: antet comis, materializare cu sursa blocată, CAS după COMMIT, două materializări simultane, săptămână intermediară comisă în timpul unei materializări). Proba lasă planuri comise, deci după ea revenirea refuză pe acea clonă.

Nedovedit până la clonă / producție:

- comportamentul pe schema reală (trigger-e și vederi existente pe tabelele citite; coloanele reale HR / Logistică / pontaj / alimentări);
- concurența reală cu două conexiuni (doar pe clonă). Amprenta structurii (md5) e calculată pe PGlite: dacă deparsarea diferă pe clonă, aplicarea pică în postcondiție fără să schimbe nimic, iar amprenta se actualizează;
- timpul cap-coadă (rețea + PostgREST + ecran), care se măsoară după deploy, din ecran.
