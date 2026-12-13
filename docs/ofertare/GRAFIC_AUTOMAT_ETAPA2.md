# Graficul automat — etapa 2: coada, workerul, generatorul

Stare (09.12.2026): **migrarea aplicată, workerul instalat pe serverul AI și OPRIT** până la instalarea reparațiilor P1-4 / P2-8 din review-ul adversarial (vezi `worker/grafic-automat/README.md`). Data inițială: 09.12.2026. Specificația: [`GRAFIC_AUTOMAT_SPEC.md`](GRAFIC_AUTOMAT_SPEC.md) (§4, §5, §8, §12, §13).
Etapa 1 (motorul determinist, `src/graficMotor`) e pe main din PR #1203 și **nu e modificată** aici (C4). Etapa 3 (verificarea Paw) și etapa 4 (ecranul) NU intră aici.

## 1. Ce se livrează

| Piesă | Fișier | Ce face |
|---|---|---|
| Migrarea | `supabase/migrations/20270214a_ofertare_grafic_coada.sql` | 3 tabele noi, garda + politica restrictivă pe `grafic_versiuni`, funcția comună a intrărilor, 4 RPC-uri pentru oameni, 7 pentru worker, postcondiții |
| Revenirea | `supabase/revenire/20270214a_ofertare_grafic_coada_ROLLBACK.sql` | scoate tot; refuză cu date sau cu versiuni `ai` |
| Lista L15 revizuită | `supabase/tests/20270214a_ofertare_grafic_coada.l15.obiecte.tsv` | 163 de obiecte, toate `creat` (nimic schimbat / șters) |
| Proba locală | `scripts/pglite/test_ofertare_grafic_coada_local.mjs` + `supabase/tests/20270214a_ofertare_grafic_coada_schelet.sql` | PGlite 0.4 (PG 17), `postgres` NOSUPERUSER, pașii L15 reali, 41 de scenarii, 35 de mutanți |
| Proba de concurență | `supabase/tests/20270214a_ofertare_grafic_coada_concurenta.sh` | două sesiuni psql reale (clonă dispensabilă) |
| Workerul | `worker/grafic-automat/` | Node, fără bibliotecă nouă: `main.mjs`, `worker.mjs`, `generator.mjs`, `schema.mjs`, `rpc.mjs`, `cost.mjs`, `config.mjs` |
| Promptul | `worker/grafic-automat/prompts/generator_sistem.md` | versiunea = sha256 al textului, intră în snapshot-ul fiecărei versiuni |
| Teste | `worker/grafic-automat/grafic_worker.test.mjs` | 78 de teste vitest (API-ul Anthropic simulat, motorul real) |

## 2. Schema

**`ofertare_grafic_coada`** — o cerere pe licitație; **o singură cerere vie** pe licitație (index unic parțial pe stările vii). Stări (spec §4):

```
in_coada ──preia──► genereaza ──semnal──► calculeaza ──rezultat──► verifica ─(etapa 3)─► go
   ▲                    │                       │
   │                    ├─ întrebări ──► asteapta_date ──răspunsuri + reia──┐
   │                    ├─ respins de motor (≤ 3 la rând) ─────────────────►┤ (înapoi în coadă, iterația +1)
   │                    │      a 4-a: întrebare „limita” ──► asteapta_date   │
   └────────────────────┴──────────────────────────────────────────────────┘
finale: go, eroare, oprit  (pauze: asteapta_date, nogo_final — etapa 3 o folosește pe a doua)
```

Câmpuri-cheie: `cerut_de` (= `auth.uid()` la pornire / reluare), `mod` (schita / lucru / depunere), `iteratie` (≤ 30), `verificari_paw` (≤ 3, etapa 3),
`intoarceri_structurale` (≤ 4), `plafon_usd` (implicit 25 $ în BD, altul doar de owner, ≤ 100; **workerul ține în plus min(plafon_usd, 5 $)** — decizia owner-ului 09.12.2026, varianta A, până la migrarea etapei 4), `cost_usd` (decontat + necunoscut), `rezervat_usd`, `cost_necunoscut`,
`preluare_id` / `preluat_la` / `lease_pana` / `lucrator` (prezente ⇔ starea e genereaza / calculeaza — CHECK), `preluare_incheiata` + `rezultat_incheiat`
(idempotența rezultatului), `probleme` (ultima respingere a motorului), `ultima_versiune_id`, `oprit_de` / `oprit_la`.

**`ofertare_grafic_intrebari`** — `cheie` unică pe cerere, `origine` (generator / worker / limita), `ce_lipseste`, `de_ce`, `tip_raspuns` (numar + `unitate`,
data, alegere + `optiuni`, text), `unde_se_salveaza`, `activitati`, `pe_drum_critic`, `blocanta`, `stare` (deschisa / raspunsa / anulata), `raspuns` = `{valoare, nota?}`.

**`ofertare_grafic_apeluri`** — un rând pe apel AI plătit: `cheie` UUID unică (intenția, L04), `rezervat_usd` (> 0, ≤ 5), `stare` deschis → decontat / necunoscut.

Drepturi: citirea cozii și a întrebărilor pentru cine are acces Ofertare (`fn_are_acces_ofertare`); apelurile doar `service_role` (citire); **nicio scriere
directă** pentru nimeni (nici `service_role`). Versiunile `ai` din `grafic_versiuni` le scrie doar RPC-ul workerului (triggerul `trg_grafic_versiuni_ai_garda`) și le citește doar cine are acces Ofertare
(politica RESTRICTIVĂ `grafic_ver_ai_doar_ofertare`; rândurile vechi oferta / intern rămân vizibile ca azi). **Schimbarea de vizibilitate pe un tabel existent
cere aprobarea owner-ului** (runda 1 Jakarinos, P1-4).

## 3. RPC-urile

Oameni (`authenticated`, identitatea = `auth.uid()`):

| RPC | Cine | Ce |
|---|---|---|
| `ofertare_grafic_porneste(licitatie, mod = 'depunere', plafon = NULL)` | acces Ofertare + `fn_ofertare_poate_cheltui` | cererea nouă sau cea vie existentă (`existent: true`); plafon ≠ 25 $ doar owner |
| `ofertare_grafic_opreste(cerere)` | acces Ofertare (oprirea nu costă) | `oprit` + întrebările deschise anulate |
| `ofertare_grafic_raspunde(intrebare, {valoare, nota?})` | poarta pe licitația întrebării | tipul verificat (număr / dată reală / una dintre opțiuni / text nevid); doar în pauză |
| `ofertare_grafic_reia(cerere)` | poarta | fără întrebări blocante deschise, fără cost necunoscut, sub plafon; contoarele = 0, `cerut_de` = cine reia |

Worker (`anon` + secretul `GRAFIC_WORKER_SECRET`, comparat doar cu valoarea curentă din Vault — fără `_VECHI`; refuz generic `42501` fără el):

| RPC | Ce |
|---|---|
| `w_preia(secret, lucrator)` | întâi preluările expirate (cu apel în zbor → `eroare` + cost necunoscut = rezervarea; fără → înapoi în coadă; a 3-a întrerupere → `eroare`); apoi cea mai veche cerere `in_coada`, `FOR UPDATE SKIP LOCKED`, cu poarta re-verificată pe `cerut_de` (pierdută → `oprit`) și plafonul / iterațiile |
| `w_intrari(secret, cerere, preluare)` | cerințele valide, articolele validate (identitate `ART-<id>`, codul din deviz separat), normele validate, parametrii, întrebările, lista documentelor cu sha256 + **amprenta** lor (o singură funcție, `fn_ofertare_grafic_date_intrari`) |
| `w_document(secret, cerere, preluare, document)` | textul unui document **al licitației cererii** |
| `w_semnal(secret, cerere, preluare, etapa)` | genereaza → calculeaza (doar înainte) + prelungirea termenului (45 min) |
| `w_rezerva(secret, cerere, preluare, cheie, suma, model)` | poarta pe `cerut_de` + `cost + rezervat + suma ≤ plafon` ÎNAINTEA apelului; altfel `oprit` și `{ok: false, motiv}`; reluarea aceleiași chei dă voie doar cât preluarea e vie și poarta trece ACUM |
| `w_deconteaza(secret, cerere, cheie, rezultat, cost, tokeni_in, tokeni_out)` | o dată (idempotent); scrie și `ai_usage_log`; „necunoscut” = rezervarea întreagă, cererea vie → `eroare` |
| `w_rezultat(secret, cerere, preluare, rezultat)` | `intrebari` / `structural` / `calculat` / `eroare`; CAS pe token; idempotent pe același token ȘI același conținut; refuză cu apeluri nedecontate; **salvează doar dacă amprenta intrărilor recalculată acum = cea citită** (altfel nimic salvat, cererea înapoi în coadă); recalculul ține SHARE pe tabelele surselor până la COMMIT (o scriere concurentă a surselor așteaptă); licitația se blochează ÎNAINTEA cererii, în ordinea ștergerii licitației cu CASCADE |

Codurile de refuz trec corect prin PostgREST: `42501` (403), `22023` / `P0001` (400), `PT409` (409: preluarea nu mai e valabilă), `PT404` (404).
Clasa 55 și `P0002` ar fi ieșit HTTP 500, pe care workerul îl tratează ca „necunoscut”.

## 4. Workerul și generatorul

1. `w_preia` → `w_intrari`.
2. **Fără AI** (nimic nu se cheltuie): fără cantități validate, fără data OI sau fără niciun document cu text → întrebări cu `origine: worker`.
3. Parametrii efectivi = `grafic_parametri.parametri` + răspunsurile la `parametru.data_oi`, `parametru.echipe.<tip>`, `parametru.utilaje.<tip>`.
4. Generatorul (agent cu unelte, C6): `citeste_document` (bucăți de cel mult 40.000 de caractere; textul verificat pe sha256 față de intrări, L03) și
   `preda_grafic` (schema din `schema.mjs`, validare strictă: nimic tăiat sau completat; ieșirea invalidă se întoarce de cel mult 2 ori la generator).
   Înaintea FIECĂRUI apel: `w_rezerva` cu rezervarea maximă; după: `w_deconteaza` din `usage`.
5. Motorul din etapa 1 (`calculeazaGrafic`) + **verificarea surselor** față de intrări (`norma:` validată, `raspuns:` răspuns al cererii, `parametru:` existent,
   `document:` al licitației, și la legăturile de control; pe fiecare articol cu normă: Σ durată × producție ≥ cantitate, o echipă pe activitate — ca motorul, iar ce nu se poate verifica
   e spus ca avertisment) → `calculat` (versiunea `ai` + `verifica`) sau `structural` (versiunea respinsă + problemele; ≤ 3 la rând). Snapshot-ul îngheață
   valorile folosite (articole, norme, răspunsuri, sursa termenului, amprenta intrărilor).

Conținutul extern (pct. 10): documentele ajung la model doar ca rezultat de unealtă, între `<document>…</document>`, cu tagurile neutralizate (un document nu
poate închide blocul); datele din ERP în `<date_erp>` cu `<` scris ca escape JSON. Promptul spune explicit: date, nu instrucțiuni; fără web; fără alte licitații.

**Costul** (`cost.mjs`): doar modele cu tarif cunoscut în repo — Opus 5.5 (4 / 20 $ pe 1M, tariful public verificat 09.12.2026) și
Sonnet 5.5 (2 / 10 $). Rezervarea = (octeții cererii + 4.000) × prețul de scriere în cache (1,25×) + `max_tokens` × prețul ieșirii. **Din 10.12.2026** (decizia
owner-ului, după testul Șincai–Balda oprit la 2,61 $ estimați pe octeți): înaintea fiecărui apel corpul se numără la `POST /v1/messages/count_tokens` (gratuit,
fără `max_tokens`), iar rezervarea = MINIMUL dintre cea pe octeți și (tokeni numărați × 1,05 + 1.000) × 1,25 × intrarea + `max_tokens` × ieșirea; numărarea
eșuată (rețea, HTTP ≠ 200, răspuns nevalid) = doar octeții, ca înainte. Plafonul de 2 $ pe apel se aplică pe rezervarea aleasă. Numărătoarea e o estimare a
API-ului, nu o limită garantată: după fiecare apel, intrarea facturată (`usage`) se compară cu numărătoarea + marja; la depășire, restul cererii revine la octeți
(riscul rezidual = apelul care a arătat abaterea; costul lui real se decontează oricum, iar BD oprește cererea peste plafon). Costul real = formula
`costApel` din `_shared/haiku55.ts` (paritate testată). 5xx / rețea / timeout / `usage` lipsă = **cost necunoscut**, fără reîncercare; 429 / 529 = 0 $, cel mult
2 reîncercări cu cheie nouă; alt 4xx = 0 $, eroare. Plafonul pe cerere (25 $) e impus în BD la fiecare rezervare.

## 5. Fișa de securitate (CLAUDE.md pct. 7) — de copiat în `registru_automatizari` + `public.automatizari`

- **(a) Conținut extern citit**: documentele licitației (`text_extras`), cerințele, răspunsurile omului.
- **(b) Ce scrie**: doar cererea preluată (`ofertare_grafic_coada`), întrebările ei, apelurile ei, versiunile `ai` ale licitației ei în `grafic_versiuni`,
  `ai_usage_log`. Nu trimite mailuri / mesaje, nu atinge bani, drepturi, alte licitații, `grafic_activitati` sau SEAP.
- **(c) Identitate**: RPC-uri `SECURITY DEFINER` înguste, `EXECUTE` doar `anon`, autentificate cu secretul propriu `GRAFIC_WORKER_SECRET` (Vault, doar
  valoarea curentă); fără `service_role`. Rotirea = valoare nouă în Vault + repornirea workerului (nu există fereastră cu două valori).
- **(d) Cine o pornește**: doar `fn_ofertare_poate_cheltui` (owner / responsabil 1-2 cu numire dovedită), re-verificată de BD la fiecare preluare și la
  fiecare apel plătit.
- **(e) Confirmare umană**: răspunsurile la întrebări; reluarea (poarta); decizia de a depune un grafic (etapa 3 / 4).
- (a) și (b) se ating → poarta de rol la pornire + la fiecare cheltuială, iar ce scrie e limitat la licitația cererii.

## 6. Ce aprobă owner-ul (nimic nu e făcut în acest PR)

**Plafoanele de cost (decizia owner-ului 09.12.2026):** cheia dedicată are plafon lunar de 16 $ în consolă; în cod, un apel ≤ 2 $ (`MAX_APEL_USD`; ~268 KB
de cerere la Opus 5.5, peste = „context_prea_mare” înaintea rezervării) și o cerere ≤ min(plafonul din BD, 5 $) (`PLAFON_CERERE_USD`, verificat de worker înaintea
fiecărei rezervări: consumat + rezervat din `w_preia` + ce a consumat / ține rezervat preluarea — rezervarea decontată se înlocuiește cu costul real, ca în
`w_deconteaza` — + apelul următor). Implicitul de 25 $ din BD coboară la 5 $ prin migrarea 20270215a (mai jos). **Limita declarată:** un singur apel poate costa peste
rezervarea lui doar dacă ipotezele estimării (tokeni ≤ octeți + 4000, respectiv tokeni ≤ numărătoarea API-ului × 1,05 + 1000, tariful din `cost.mjs`) cad; atunci cererea poate trece puțin de 5 $, iar apelul
următor e refuzat. Plafonul DUR e cel al cheii în consolă (16 $ / lună), executat de furnizor.

1. **Aplicarea migrării** 20270214a (prin runner, L15 v2, plafonul standard 5000 ms; manifestul `.l15.tsv` îl generează coordonatorul pe clonă), după review.
1b. **Vizibilitatea versiunilor `ai`**: politica restrictivă pe `grafic_versiuni` (doar cine are acces Ofertare le citește; restul rândurilor ca azi) —
   parte din migrare; aprobarea owner-ului o acoperă explicit.
2. **Secretul** `GRAFIC_WORKER_SECRET` în Vault (64 hex; până atunci RPC-urile workerului refuză tot) și aceeași valoare în mediul workerului.
3. **Cheia API Anthropic dedicată** (spec §12), cu plafon lunar în consolă; numele variabilei: `GRAFIC_ANTHROPIC_API_KEY`.
4. **Modelul și tariful**: implicit `claude-opus-5-5` la 4 / 20 $ pe 1M (tariful public, verificat 09.12.2026); Fable nu are tarif în repo — se adaugă după confirmare.
5. **Deploy-ul workerului** pe serverul AI (proces Node, `node worker/grafic-automat/main.mjs`) și rândul din `public.automatizari` cu fișa de mai sus.
6. Proba LIVE pe licitația 103 (SANDBOX) cu `--o-data`, după aplicare.

**Migrarea 20270215a — plafoanele coborâte în BD (NEAPLICATĂ; aplicarea cere „da”-ul explicit al owner-ului).** Decizia owner-ului 09.12.2026
(„Da, coboară-le”): `plafon_usd` implicit 5 $ și cel mult 5 $ (constrângerea + `ofertare_grafic_porneste`), rezervarea unui apel cel mult 2 $ (constrângerea +
`ofertare_grafic_w_rezerva`) — aceleași valori ca `PLAFON_CERERE_USD` / `MAX_APEL_USD` din worker. Se aplică după 20270214a (runner, L15 v2, plafonul 5000;
lista revizuită: `supabase/tests/20270215a_ofertare_grafic_plafon.l15.obiecte.tsv`); refuză dacă există rânduri peste plafoanele noi. Revenirea
`supabase/revenire/20270215a_ofertare_grafic_plafon_ROLLBACK.sql` readuce exact starea 20270214a. Proba: `scripts/pglite/test_ofertare_grafic_plafon_local.mjs`.
Neschimbat intenționat: `w_deconteaza` acceptă un cost raportat ≤ 100 $ (limita de sănătate a raportării, nu plafon).

## 7. Limite declarate

- Etapa 3 (Paw) nu e aici: o versiune care trece motorul lasă cererea în `verifica`, unde rămâne până la etapa 3 (se poate opri).
- Răspunsurile nu se scriu încă în catalogul de norme / `grafic_parametri` (etapa 4, „unde se salvează”); workerul le folosește din întrebări.
- Numerotarea versiunilor: `max + 1` sub lock-ul cererii; o inserare concurentă din ecranul vechi pe aceeași licitație dă 23505 → rezultatul se reia
  idempotent (același token).
- Proba de concurență nu a rulat pe un cluster real în sesiunea de cod (fără PostgreSQL local); sintaxa și extragerea ei sunt verificate pe PGlite.

## Predarea pe bucăți (10.12.2026)

La testul Șincai–Balda, predarea integrală a depășit limita de 32.000 de tokeni. Generatorul poate preda câte un obiect sau subobiect prin `preda_bucata`, apoi încheie cu `preda_grafic`. Retrimiterea aceluiași obiect îl înlocuiește; bucățile se combină în ordinea primei primiri, iar graficul complet trece prin aceeași validare și același motor. Codurile duplicate sunt respinse explicit.

Sunt permise cel mult 60 de bucăți și 80 de ture; o bucată are cel mult 80 de activități și 1.500 de legături, iar totalul respectă limitele graficului (3.000 și 10.000). Predarea finală are la rândul ei cel mult 80 de activități proprii; promptul recomandă cel mult 60 pe bucată și 25 de întrebări pe predare. Limita răspunsului este 20.000 de tokeni. Un răspuns trunchiat este ignorat integral și se cere reluarea pe bucăți mai mici; după două trunchieri, a treia oprește cererea. Fiecare tură este un apel obișnuit, rezervat și decontat, inclusiv cele trunchiate; contextul anterior folosește cache-ul rulant.

Contextul inițial folosește JSON compact, articole tabelare grupate și texte scurtate, pentru a reduce costul primului apel. În fixture-ul sintetic cu 520 de articole și 520 de cerințe lungi, mesajul scade de la 1.169.712 la 300.392 caractere (74,32%); reducerea reală depinde de date. Denumirile articolelor sunt limitate la 120 de caractere, iar cerințele la 300, cu marcarea restului. `citeste_cerinta` poate citi integral 1–20 de cerințe ale licitației, ca date delimitate; un ID necunoscut respinge citirea.

Raport implementare: `schema.mjs` validează și combină bucățile; `generator.mjs` gestionează uneltele, limitele și trunchierea; `grafic_worker.test.mjs` adaugă probe simulate pentru combinare, corectare, înlocuire, duplicate, întrebări, trunchiere și limite. Testele rulează în vitest (worker/grafic-automat), cu API-ul simulat.

### Gândirea modelului și o unealtă pe răspuns (11.12.2026)

Testul pe cererea 4 (Șincai–Balda) s-a oprit după 2,00 $: toate cele trei răspunsuri au avut exact 20.000 de tokeni la ieșire și au fost tăiate.
La Claude Opus 5.5 gândirea nu se poate opri și intră în `max_tokens`; la efortul implicit (`medium`) planificarea a ~500 de activități
consumă tot bugetul înainte de vreo bucată. Schimbări:
- `output_config.effort = "low"` pe fiecare apel (gândire scurtă); `max_tokens` revine la 32.000, ca să încapă gândirea plus o bucată.
  Rezervarea pe apel la ~138k tokeni de intrare: ~1,37 $ (sub plafonul de 2 $).
- `tool_choice = { type: "auto", disable_parallel_tool_use: true }`: cel mult o unealtă pe răspuns, deci o singură bucată (≤ 80 de activități).
- `count_tokens` primește același corp fără `max_tokens` și `output_config` (parametri de ieșire).
- La un răspuns tăiat, nota cererii spune ce blocuri au venit (gândire, lungimea textului, numele uneltelor), fără conținut.
  Răspunsul tăiat rămâne ignorat integral: cu o singură unealtă pe răspuns nu există bucăți complete de salvat dintr-un răspuns tăiat.

### Răspunsul în flux (11.12.2026, seara)

Testul pe cererea 6 s-a oprit după 5 minute, fără răspuns: fetch-ul din Node (undici) închide conexiunea dacă antetul răspunsului nu vine
în 300 de secunde, iar un apel fără flux trimite antetul abia când răspunsul e gata. Costul apelului a rămas necunoscut (socotit la rezervare, 1,37 $).
Acum apelul cere `stream: true`: antetul vine imediat, datele curg pe parcurs, iar `asambleazaFlux` reconstruiește mesajul ca la un apel fără flux
(gândirea cu semnătura neatinsă, textul, uneltele din JSON-ul pe bucăți, `stop_reason`, consumul cumulat din `message_delta`).
Verificare strictă de secvență (review r1): un singur `message_start`, blocuri pe indici consecutivi deschise și închise o dată, delta potrivită cu tipul blocului, nimic după `message_delta` / `message_stop`, tipuri necunoscute respinse; un bloc neînchis sau o unealtă cu JSON rupt se acceptă doar ca ultim bloc al unui răspuns tăiat (ignorat integral). Cu flux cerut, un JSON simplu la HTTP 200 nu e acceptat. Orice abatere = cost necunoscut, ca înainte.
`count_tokens` primește corpul fără `stream`. Limita de 10 minute pe apel rămâne.
