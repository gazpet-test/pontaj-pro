# Execuție → proiect → fila „Echipe”: baza de date (PR 2)

Stare: **migrarea `20270328a_executie_plan_echipe` e NEAPLICATĂ.** Se aplică doar prin runner-ul oficial (`scripts/livrare_migrare.sh`), după proba pe clonă, review și „da”-ul owner-ului. Ecranul (PR 1, branch `executie/fila-echipe`) folosește exact contractul de mai jos.

Fișiere:

| Ce | Unde |
|---|---|
| Migrarea | `supabase/migrations/20270328a_executie_plan_echipe.sql` (versiunea 20270328100000) |
| Revenirea | `supabase/revenire/20270328a_executie_plan_echipe_ROLLBACK.sql` (20270328100001; refuză dacă există orice plan salvat) |
| Testul static | `supabase/tests/20270328a_executie_plan_echipe.test.js` (vitest) |
| Proba locală | `supabase/tests/pglite/20270328a_executie_plan_echipe_local.mjs` (PGlite, secțiunile t0, t1, t4, t5, t6) |
| Proba pe clonă | `supabase/tests/20270328a_executie_plan_echipe_clona.sql` (o tranzacție anulată) |
| Concurența pe clonă | `supabase/tests/20270328a_executie_plan_echipe_concurenta.sh` (două sesiuni, nimic comis) |

## 1. Decizii (de confirmat de owner)

Modelul urmează analiza de arhitectură (GO pe model separat). Punctele marcate **de confirmat de owner** sunt implementate așa cum le-a cerut brief-ul, dar trebuie confirmate înainte de aplicare.

1. **Tabele separate** pentru plan. Planul NU scrie și NU are trigger-e spre `executie_alocari_personal`, `logistica_alocari`, pontaj, instruiri, diurne. Alocările vechi (fila Șantiere, panoul Logistică) nu sunt citite de plan și nu îl citesc. *(de confirmat de owner: alocările vechi rămân independente; planul nu le vede)*
2. **Același proiect**: un om / un utilaj cel mult o dată pe zi (constrângere în baza de date, pe orice cale).
3. **Între proiecte: avertisment, nu blocare.** Răspunsul spune „planificat și pe alt proiect”; numele proiectului apare doar dacă utilizatorul are drept de citire pe el. *(de confirmat de owner; analiza recomanda blocare globală + transfer cu drept pe ambele proiecte)*
4. **Concediu, service, ITP, autorizație, angajare = avertisment, nu blocare.** Date lipsă / necitibile = nivel „necunoscut” (ex. utilaj fără niciun document ITP), nu „valabil”. *(de confirmat de owner)*
5. **Disponibilitatea întoarce doar verdictul + perioada**: fără tipul / motivul concediului, fără date medicale, CNP, salarii, documente, numere de autorizații, URL-uri.
6. **Drepturi**: `fn_executie_nod_drept` neschimbată (citire pe proiect = vede planul; scriere pe proiect = îl modifică). Niciun drept nou.
7. **Trecutul**: zilele de dinainte de azi (ora României) nu se mai modifică — nici alocările, nici **sarcina efectivă** a echipei în ziua aceea (sarcina pe zi sau, dacă nu are, sarcina săptămânii); o săptămână încheiată nu se mai salvează; săptămânile vechi rămân de citit. O echipă creată în mijlocul săptămânii începe **azi** (`prima_zi`), deci sarcina ei nu se întinde peste zilele trecute. *(de confirmat de owner: redenumirea / reordonarea unei echipe într-o săptămână parțial trecută e permisă — numele echipei e al săptămânii, nu al zilei)*
8. **Orizont**: cel mult un an înainte (`luni ≤ azi + 371 de zile`). *(de confirmat de owner)*
9. **Jurnal**: fiecare salvare / copiere lasă un rând de jurnal, doar adăugare, păstrat nelimitat, cu ce era înainte și ce e după: alocările scoase / adăugate, echipele noi / șterse / modificate (denumire, ordine, sarcină: înainte și după), sarcinile pe zi scoase (cu textul lor) și scrise (înainte și după). *(de confirmat de owner: retenția)*

## 2. Tabelele

| Tabel | Rol | Chei |
|---|---|---|
| `executie_plan_saptamani` | antetul săptămânii: proiect + luni + **versiune** | UNIQUE (proiect, luni); luni = zi de luni; versiune ≥ 0 (0 = nesalvată) |
| `executie_plan_echipe` | echipele săptămânii: denumire (1–80), ordine (0–999), sarcina săptămânii (≤ 1.000), `prima_zi` (luni sau ziua creării, fixată la creare) | FK compus spre săptămână (id, proiect, luni); `prima_zi` în săptămână |
| `executie_plan_echipe_zile` | sarcina unei echipe într-o zi (înlocuiește, pentru ziua ei, sarcina săptămânii) | PK (echipa, data); data în săptămână |
| `executie_plan_alocari` | un om (`employee_id`) SAU un utilaj (`active_id`, din `logistica_active`) într-o echipă, într-o zi | exact una dintre resurse; data în săptămână; unic (proiect, data, om) și (proiect, data, utilaj) |
| `executie_plan_operatii` | cheia fiecărei cereri (autor + cheie, amprenta sha256 a cererii, rezultatul) | UNIQUE (autor, cheie); doar adăugare; fără niciun drept pentru clienți |
| `executie_plan_jurnal` | ce s-a schimbat la fiecare operație, înainte / după (id-uri, date, echipe, sarcini; fără nume de persoane): `alocari_scoase`, `alocari_adaugate`, `echipe` = `{noi, sterse, modificate}`, `sarcini_zi` = `{scoase, scrise}` | doar adăugare |

Toate au RLS. `authenticated` are doar SELECT (pe 5 tabele, nu pe operații), prin politica `fn_executie_nod_drept(proiect_id, false)`. Nimeni (nici `service_role`) nu are INSERT / UPDATE / DELETE: scrierea trece doar prin RPC-uri.

FK-urile spre `employees`, `logistica_active` și `executie_proiecte` sunt simple (NO ACTION): un om / utilaj / proiect care apare într-un plan nu se mai poate șterge fizic (dezactivarea rămâne posibilă). *(de confirmat de owner)*

## 3. RPC-urile

| Funcție | Cine | Ce face |
|---|---|---|
| `fn_executie_plan_citeste(p_proiect bigint, p_luni date, p_resurse jsonb default null)` | citire pe proiect | starea săptămânii + disponibilitatea resurselor ei (+ a celor cerute în `p_resurse`) |
| `fn_executie_plan_salveaza_lot(p_cerere jsonb)` | scriere pe proiect | salvează STAREA COMPLETĂ a săptămânii, atomic |
| `fn_executie_plan_copiaza_saptamana(p_cerere jsonb)` | scriere pe proiect | copiază echipele + alocările unei săptămâni într-o săptămână GOALA |

Toate: `SECURITY DEFINER`, `search_path = public, pg_temp`, identitatea doar din `auth.uid()` (niciun parametru de utilizator), EXECUTE doar pentru `authenticated`. Scrierile au `lock_timeout = 1 s`: dacă săptămâna e salvată chiar acum de altcineva, refuz curat `PLAN_OCUPAT` (HTTP 409), nimic scris.

Apel din ecran (supabase-js):

```js
const { data, error } = await supabase.rpc('fn_executie_plan_salveaza_lot', { p_cerere: cerere })
// error.code = SQLSTATE ('PT409', 'PT422', 'PT400', '42501'); error.hint = codul stabil (PLAN_*); error.details = JSON (text) sau null;
// error.message = mesajul în română, pentru om
```

## 4. Contractul JSON

Datele sunt șiruri `AAAA-LL-ZZ`. Id-urile sunt numere întregi pozitive (nu șiruri). Cheile obiectelor sunt EXACT cele de mai jos (o cheie în plus sau lipsă = refuz de formă).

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
  "ok": true,
  "azi": "2027-02-03",
  "poate_scrie": true,
  "stare": {
    "proiect_id": 12, "luni": "2027-02-08", "saptamana_id": 345, "versiune": 4, "modificat_la": "2027-02-03T09:12:44.1+00:00",
    "echipe": [
      { "id": 901, "denumire": "Echipa sudură", "ordine": 0, "sarcina": "Tronson 3", "prima_zi": "2027-02-08",
        "zile": [ { "data": "2027-02-10", "sarcina": "Probe de presiune" } ],
        "alocari": [ { "data": "2027-02-08", "employee_id": 101 }, { "data": "2027-02-08", "active_id": 7 } ] }
    ]
  },
  "disponibilitate": [
    { "resursa": "persoana", "id": 101, "tip": "concediu", "nivel": "avertisment", "de_la": "2027-02-09", "pana_la": "2027-02-12" },
    { "resursa": "persoana", "id": 102, "tip": "alt_proiect", "nivel": "avertisment", "de_la": "2027-02-08", "pana_la": "2027-02-08",
      "proiecte": [ { "id": 15, "nume": "…" } ], "si_altele": false },
    { "resursa": "utilaj", "id": 7, "tip": "itp", "nivel": "necunoscut", "de_la": null, "pana_la": null }
  ]
}
```

- Săptămână nesalvată: `saptamana_id: null`, `versiune: 0`, `echipe: []`.
- Echipele: ordonate după `ordine`, apoi `id`. Alocările: după dată, apoi om, apoi utilaj.
- `poate_scrie` = dreptul de scriere pe proiect (butoanele de salvare / copiere). Zilele `< azi` se afișează doar de citit.
- `prima_zi` (doar în răspuns, nu se trimite la salvare): înaintea ei echipa nu există — în zilele de dinainte ecranul nu îi arată nici sarcina săptămânii. **Sarcina efectivă** a echipei într-o zi `d ≥ prima_zi` = sarcina pe zi, dacă există, altfel sarcina săptămânii.
- `disponibilitate` cuprinde resursele planificate în săptămână + candidații din `p_resurse`. Doar semnalele (o resursă fără semnal = nimic de spus). Tipuri:

| `tip` | Resursa | Când | `de_la` / `pana_la` |
|---|---|---|---|
| `alt_proiect` | om / utilaj | planificat în aceeași zi pe alt proiect | ziua respectivă; `proiecte` = doar cele pe care utilizatorul le poate citi; `si_altele: true` = mai e pe un proiect pe care nu-l vede |
| `concediu` | om | cerere de concediu aprobată care atinge săptămâna | perioada cererii |
| `concediu_cerut` | om | cerere depusă / aprobată de manager, neaprobată încă de HR | perioada cererii |
| `angajare` | om | inactiv (`de_la` și `pana_la` null), angajat după luni (`pana_la` = ziua dinaintea angajării), contract încetat înainte de duminică (`de_la` = ziua de după încetare) | ca în coloana stângă |
| `autorizatie` | om | o autorizație neînlocuită, neștearsă, cu expirare, expiră înainte de duminică (expirările mai vechi de un an nu se mai semnalează) | `de_la` = ziua de după prima expirare |
| `utilaj_stare` | utilaj | nu e „Functional”, e vândut sau în deep sleep (stare necunoscută = `nivel: necunoscut`) | null / null |
| `comodat` | utilaj | comodatul se termină înainte de duminică | ziua de după sfârșit |
| `service` | utilaj | fișă de service în lucru sau programată în săptămână | `de_la` = ziua fișei; `pana_la: null` (durata nu se știe) |
| `itp` | utilaj | ITP-ul expiră înainte de duminică; fără niciun document ITP = `nivel: necunoscut` | ziua de după expirare / null |

`nivel` ∈ `avertisment`, `necunoscut`. Niciun semnal nu blochează salvarea.

### 4.2 Salvarea (starea completă a săptămânii)

```json
{
  "proiect_id": 12,
  "luni": "2027-02-08",
  "versiune": 4,
  "cheie": "3f0c1e9a-6b2d-4c41-9d3e-1a2b3c4d5e6f",
  "echipe": [
    { "id": 901, "ref": null, "denumire": "Echipa sudură", "ordine": 0, "sarcina": "Tronson 3",
      "zile": [ { "data": "2027-02-10", "sarcina": "Probe de presiune" } ],
      "alocari": [ { "data": "2027-02-08", "employee_id": 101 }, { "data": "2027-02-08", "active_id": 7 } ] },
    { "id": null, "ref": "nou-1", "denumire": "Echipa nouă", "ordine": 1, "sarcina": null, "zile": [], "alocari": [] }
  ]
}
```

- `versiune` = versiunea citită (0 pentru o săptămână nesalvată). Dacă între timp altcineva a salvat: `PLAN_VERSIUNE` (409), nimic scris → ecranul recitește și îi arată omului diferența.
- `cheie` = UUID cu litere mici, **unul pe intenție** (o apăsare de „Salvează”), generat ÎNAINTE de primul `await` și păstrat până la un rezultat dovedit. Retrimiterea cu aceeași cheie și același conținut (după un răspuns pierdut / o eroare de rețea) întoarce rezultatul primei salvări cu `deja: true`, chiar dacă versiunea a crescut între timp. Aceeași cheie cu alt conținut = `PLAN_CHEIE_ALT_CONTINUT`. O eroare de rețea înseamnă „necunoscut”, nu „eșuat”: se retrimite identic.
- Echipe existente: `id` (al acestei săptămâni) + `ref: null`. Echipe noi: `id: null` + `ref` (`[A-Za-z0-9_-]{1,40}`, unic în cerere); răspunsul dă `echipe_noi: { "<ref>": <id> }`.
- Ce lipsește din cerere se ȘTERGE (echipe, sarcini pe zi, alocări). Mutarea unui om dintr-o echipă în alta = scos dintr-una, pus în cealaltă, în aceeași cerere.
- Limite: cel mult 40 de echipe, 7 sarcini pe zi pe echipă (una pe zi), **2.100 de alocări** pe cerere; un om / utilaj o singură dată pe zi în proiect.
- Zilele `< azi`: nicio alocare adăugată, scoasă sau mutată, iar **sarcina efectivă** a fiecărei echipe în fiecare zi trecută (de la `prima_zi`) rămâne aceeași — nici prin ștergerea echipei. Se trimit neschimbate, așa cum au fost citite. Echipele noi nu primesc sarcini pe zi în trecut.
- **Schimbarea sarcinii săptămânii în mijlocul săptămânii**: dacă echipa are zile trecute fără sarcină pe zi, ele ar lua sarcina nouă → `PLAN_ZI_TRECUTA`. Ecranul o face posibilă trimițând, în aceeași cerere, pentru fiecare zi trecută a echipei (`prima_zi ≤ d < azi`) fără sarcină pe zi, o sarcină pe zi egală cu sarcina săptămânii de până acum („fixarea trecutului”; e singura scriere permisă pe o zi trecută, pentru că nu schimbă ce se vede). Același lucru la ștergerea sarcinii săptămânii.
- **Excepție: sarcina săptămânii era goală** (`null`). Zilele trecute nu au ce fixa (sarcina pe zi nu poate fi goală), deci ecranul NU pune sarcina săptămânii; o scrie ca sarcină pe zi pe fiecare zi de la `max(azi, prima_zi)` până duminică, iar sarcina săptămânii rămâne `null`. Zilele trecute rămân fără sarcină. Trimiterea sarcinii săptămânii în acest caz = `PLAN_ZI_TRECUTA` (cerere refăcută de ecran pe calea de mai sus).

Răspuns (succes):

```json
{
  "ok": true, "deja": false, "tip": "salveaza", "proiect_id": 12, "luni": "2027-02-08", "saptamana_id": 345, "versiune": 5,
  "echipe_noi": { "nou-1": 902 },
  "modificari": { "alocari_adaugate": 1, "alocari_scoase": 0, "alocari_mutate": 3, "echipe_noi": 1, "echipe_sterse": 0,
                  "echipe_modificate": 0, "sarcini_pe_zi": 1 },
  "azi": "2027-02-03", "poate_scrie": true, "stare": { "...": "ca la citire" }, "disponibilitate": [ "...ca la citire" ]
}
```

O cerere fără nicio schimbare trece, dar nu crește versiunea.

### 4.3 Copierea

```json
{ "proiect_id": 12, "luni_sursa": "2027-02-08", "luni_tinta": "2027-02-15", "versiune": 0, "cheie": "8e1d…" }
```

- Ținta trebuie să fie GOALĂ (nicio echipă), altfel `PLAN_TINTA_NEGOALA`. `versiune` = versiunea țintei (0 dacă e nesalvată).
- Echipele sursei devin echipe noi (`ref` = `s<id sursă>`), cu denumire, ordine, sarcini; alocările și sarcinile pe zi se mută cu același număr de zile. Zilele-țintă deja trecute se sar: `alocari_sarite_trecut` spune câte alocări.
- Echipele copiate primesc `prima_zi` = luni-țintă sau, dacă ținta e săptămâna curentă, azi.
- Răspuns: ca la salvare, cu `tip: "copiaza"` și `alocari_sarite_trecut` (păstrat în rezultatul operației; numărat în aceeași instrucțiune care citește sursa, deci din aceeași fotografie ca alocările copiate). Aceeași regulă a cheii: retrimiterea cu aceeași cheie e recunoscută ÎNAINTEA citirii sursei, deci întoarce rezultatul primei copieri (`deja: true`, același `alocari_sarite_trecut`) chiar dacă între timp sursa a fost golită sau schimbată.

## 5. Refuzurile (codul stabil e în `error.hint`)

| HINT | SQLSTATE (HTTP) | Când | Ce face ecranul |
|---|---|---|---|
| `PLAN_FARA_CONT` | 42501 (401/403) | fără utilizator logat | relogare |
| `PLAN_FARA_DREPT` | 42501 (403) | fără drept pe proiect (citire / scriere); proiect inexistent = același refuz | mesaj, fără reîncercare |
| `PLAN_CERERE_INVALIDA` | PT400 (400) | forma cererii (chei, proiect, versiune, cheie) | eroare de program, nimic scris |
| `PLAN_LUNI_INVALIDA` | PT400 (400) | `luni` lipsă / nu e zi de luni / copiere în aceeași săptămână | idem |
| `PLAN_RESURSE_INVALIDE` | PT400 (400) | `p_resurse` greșit la citire | idem |
| `PLAN_PREA_MULTE_ECHIPE` | PT400 (400) | peste 40 de echipe | mesaj |
| `PLAN_ECHIPA_INVALIDA` | PT400 (400) | forma unei echipe (id / ref, denumire, ordine, sarcină) | mesaj |
| `PLAN_ECHIPA_DUBLA` | PT400 (400) | aceeași echipă (id / ref) de două ori | eroare de program |
| `PLAN_ZI_INVALIDA` | PT400 (400) | sarcină pe zi în afara săptămânii / text greșit | mesaj |
| `PLAN_ZI_DUBLA` | PT400 (400) | două sarcini pentru aceeași zi în aceeași echipă | mesaj |
| `PLAN_PREA_MULTE_ALOCARI` | PT400 (400) | peste 2.100 de alocări; `details.alocari` | mesaj |
| `PLAN_ALOCARE_INVALIDA` | PT400 (400) | forma unei alocări (dată în săptămână, exact un om SAU un utilaj) | mesaj |
| `PLAN_RESURSA_DE_DOUA_ORI` | PT422 (422) | același om / utilaj de două ori în aceeași zi pe proiect; `details.dubluri` | marchează dublurile |
| `PLAN_RESURSA_NECUNOSCUTA` | PT422 (422) | om / utilaj inexistent; `details.employee_ids` / `active_ids` | recitește listele |
| `PLAN_ECHIPA_NECUNOSCUTA` | PT422 (422) | o echipă cu `id` care nu e a acestei săptămâni | recitește |
| `PLAN_SAPTAMANA_TRECUTA` | PT422 (422) | săptămâna s-a încheiat; `details.azi` | doar citire |
| `PLAN_ZI_TRECUTA` | PT422 (422) | o schimbare pe o zi < azi (alocare, sarcină efectivă, sarcină pe zi a unei echipe noi); `details.azi` | recitește; la schimbarea sarcinii săptămânii fixează zilele trecute (§4.2) |
| `PLAN_PREA_DEPARTE` | PT422 (422) | peste un an înainte | mesaj |
| `PLAN_TINTA_NEGOALA` | PT422 (422) | copiere într-o săptămână cu echipe | mesaj |
| `PLAN_SURSA_GOALA` | PT422 (422) | copiere dintr-o săptămână fără echipe | mesaj |
| `PLAN_VERSIUNE` | PT409 (409) | altcineva a salvat între timp; `details.versiune_curenta` / `versiune_trimisa` | recitește, arată diferența, nimic scris |
| `PLAN_CHEIE_ALT_CONTINUT` | PT409 (409) | aceeași cheie, alt conținut | cheie nouă doar după recitire |
| `PLAN_OCUPAT` | PT409 (409) | salvată chiar acum de altcineva (așteptare > 1 s / blocaj) | reîncearcă după câteva secunde cu ACEEAȘI cheie |
| `PLAN_JURNAL_IMUABIL` | 42501 | orice UPDATE / DELETE / TRUNCATE pe jurnal / operații (și pentru administrator) | — |

Toate refuzurile au loc ÎNAINTE de orice scriere sau anulează tot apelul: un refuz = nimic scris. Orice altă eroare (rețea, 500) = rezultat necunoscut → retrimitere identică (aceeași cheie).

## 6. Ordinea lock-urilor (aceeași pe toate căile de scriere)

lacătul consultativ pe (autor, cheie) → rândul săptămânii (INSERT … ON CONFLICT DO NOTHING, apoi FOR UPDATE; CAS pe versiune) → alocări (DELETE) → sarcini pe zi (DELETE) → echipe (DELETE / UPDATE / INSERT) → sarcini pe zi (INSERT / UPDATE) → alocări (INSERT) → versiunea → operația → jurnalul. Toți scriitorii unei săptămâni trec întâi prin rândul ei, deci nu se pot bloca în ciclu. Săptămâni diferite (chiar ale aceluiași proiect) se salvează în paralel. Copierea ia același lacăt consultativ (reintrant în tranzacție) înainte să citească sursa; sursa se citește fără lock (o singură instrucțiune, o fotografie consistentă).

Ce așteaptă o a doua salvare a aceleiași săptămâni: dacă antetul e creat chiar de prima (încă necomis) — inserarea antetului (`transactionid`); dacă antetul exista deja — rândul lui, modificat / blocat de prima (`transactionid` / `tuple`); aceeași cheie — lacătul consultativ (`advisory`). În toate cazurile, după 1 s: `PLAN_OCUPAT`; după COMMIT-ul primei: CAS → `PLAN_VERSIUNE`.

## 7. Probe și ce nu e încă dovedit

Dovedit local (fără bază reală):

- **PGlite** (PostgreSQL 17 în proces, schemă sintetică tip Supabase, date sintetice): aplicare + refuzuri (fără marcaj, lanț de drept schimbat, coloană lipsă, drept cu „grant option” strecurat), a doua aplicare refuzată; amprenta comună migrare / revenire (structura + securitatea: proprietar, RLS / FORCE, drepturi cu „grant option” pe tabele / coloane / secvențe, politici, trigger-e inclusiv coloanele evenimentului, trigger-ele interne ale cheilor străine pe ambele capete, reguli SQL, moștenire, persistență / identitate de replicare / opțiuni de tabel, colația (calificată cu schema) și coloanele generate, parametrii secvențelor și orice secvență legată de o coloană a planului (din orice schemă), proprietățile funcțiilor (inclusiv argumentele cu valorile lor implicite, costul, funcția de suport) și drepturile lor; forma textului fixată cu `quote_all_identifiers = off`, deci aplicarea → revenirea → re-aplicarea trec și dintr-o sesiune cu setarea pornită); revenirea refuzată, fără să șteargă nimic, la 24 de derive (secvență cu MAXVALUE / CYCLE sau alt increment, o secvență străină legată de o coloană, colația cu același nume din altă schemă, valoarea implicită a unui argument schimbată, coloană adăugată, trigger dezactivat, trigger restrâns la `UPDATE OF`, cheile străine dezactivate pe oricare capăt, o regulă `ON INSERT DO INSTEAD NOTHING` pe jurnal, un tabel copil prin moștenire, identitatea de replicare schimbată, politică extinsă, RLS oprit, FORCE RLS, INSERT acordat, SELECT / EXECUTE cu „grant option”, drept pe coloană, drept pe secvență, volatilitate schimbată, funcție internă făcută DEFINER, `lock_timeout` scos); tranziția „sarcină goală → text” în mijlocul săptămânii pe calea ecranului; proba pentru clonă fără coloanele opționale (S5b = NEACOPERIT, nu eroare); matricea de drepturi (owner, editor, viewer, fără modul, cont restrâns pe proiect, cont pe alt proiect, anon, service_role); retrimitere, cheie cu alt conținut, versiune veche; zilele trecute (alocări + sarcina efectivă: schimbare / ștergere / fixare parțială / fixare greșită refuzate, fixarea corectă acceptată; echipă nouă = prima zi azi); jurnalul înainte / după; copiere (și parțial trecută) + retrimiterea ei după golirea sursei; avertismentele și absența datelor sensibile; eroare forțată la ultima scriere = zero modificări; jurnal doar-adăugare; 2.100 acceptate / 2.107 refuzate; 300 de mutări (~60 ms pe PGlite); revenire → catalog identic → re-aplicare; revenire refuzată cu planuri; 19 mutanți ai migrării prinși; proba pentru clonă rulată pe PGlite (trece; prinde 8 mutanți, inclusiv o politică `USING (true)`).
- **Static** (vitest): forma pentru runner, amprentele (corpuri + structură), postcondițiile exacte, drepturile, regulile citite din text, coduri documentate.

De făcut pe clonă (coordonatoarea): aplicare → proba pe clonă → concurența → revenire → re-aplicare → proba pe clonă din nou. Opțional, pe o clonă **de unică folosință**: concurența cu `PROBA_328_COMITE=da` (C6 / C7: antet deja comis, CAS după COMMIT) — lasă planuri comise, deci după ea revenirea refuză pe acea clonă.

Nedovedit până la clonă / producție:

- comportamentul pe schema reală (trigger-e și vederi existente pe tabelele citite; coloanele reale ale tabelelor HR / Logistică);
- concurența reală (două conexiuni) — doar pe clonă; amprenta structurii (md5) e calculată pe PGlite (PostgreSQL 17, ca producția): dacă deparsarea diferă pe clonă, aplicarea pe clonă pică în postcondiție cu textul structurii (nimic schimbat) și amprenta se actualizează;
- timpul cap-coadă „sub 2 secunde” pentru 300 de mutări (rețea + PostgREST + ecran) — proba pe clonă măsoară doar timpul din bază; cap-coadă se măsoară după deploy, din ecran;
- șef de punct / manager ca roluri distincte: folosesc aceleași drepturi (`fn_executie_nod_drept`); pe clonă se testează doar conturile care există acolo.

## 8. Întrebări pentru owner

1. Între proiecte: avertisment (cum e acum) sau blocare (un om într-un singur loc pe zi, cu transfer cerut pe ambele proiecte)?
2. Ce blochează și ce doar avertizează: concediul aprobat? autorizația expirată? utilajul defect / în service / fără ITP?
3. Autorizațiile: acum orice autorizație care expiră dă semnal, fără legătură cu tipul lucrării. Trebuie legat de tipul cerut (ex. doar sudorii pe sudură)?
4. Service-ul programat: durata nu se știe (fișa are doar ziua). E suficient „din ziua fișei, durată necunoscută”?
5. Cererile depuse, încă neaprobate de HR: le arătăm ca „concediu cerut” (acum) sau deloc?
6. Alocările vechi (fila Șantiere / Logistică): rămân independente de plan (acum) sau planul trebuie să le vadă ca avertisment?
7. Un om / utilaj / proiect care apare într-un plan nu se mai poate șterge fizic (doar dezactiva). E în regulă?
8. Orizontul de un an și păstrarea nelimitată a jurnalului: în regulă?
