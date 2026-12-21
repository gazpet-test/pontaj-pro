# Pozele prin functia edge `poze-upload` (portal observatii + Probe teren): raport

Autor: Rocky (redari@), 20.12.2026. Brief: `rocky_poze_edge_upload` (decizia ownerului 20.12: varianta A = functie edge de incarcare cu URL
semnat, NU drepturi Storage pentru rolul teren). Stare: **PR draft, NIMIC aplicat, functia NEPUBLICATA, niciun secret setat, nicio schimbare de
drepturi pe user_module_access / roluri, niciun mesaj trimis.**
Baza: branch-ul `portal/probe-teren-opt-in` (PR #1464, depinde de #1463): **depinde de ambele, de rebazat dupa merge-ul lor.**

## 1. Fisiere

| Fisier | Ce e |
|---|---|
| `supabase/migrations/20270307c_poze_upload.sql` | migrarea (NEAPLICATA, prin runner) |
| `supabase/revenire/20270307c_poze_upload_ROLLBACK.sql` | revenirea (NEAPLICATA) |
| `supabase/functions/poze-upload/index.ts` | functia edge (NEPUBLICATA), cu fisa a-e in antet |
| `supabase/functions/_shared/pozeUpload.mjs` | logica functiei (JS simplu, testata cu vitest) |
| `src/lib/pozeIncarcare.js` | ajutorul din browser: cere -> urcare pe URL semnat -> confirma; aceeasi cheie la reluare |
| `src/ProbeTerenMobil.jsx` | `pozePrinEdge`: contul teren urca prin functie; contul ERP ramane pe calea de azi |
| `src/portal/PortalProbe.jsx`, `PortalAngajat.jsx`, `PortalIntrare.jsx` | butonul "Probe presiune" in portalul contului teren (doar daca serverul confirma dreptul); ecranul Probe incarcat lenes |
| `src/portal/PortalObservatii.jsx`, `portalLogica.js` | poza optionala a observatiei; id-ul pozei intra in continutul intentiei |
| `supabase/tests/20270307c_poze_upload_schelet.sql`, `scripts/pglite/poze_upload_baza.mjs`, `test_poze_upload_local.mjs`, `genereaza_20270307c_amprente.mjs` | proba PGlite (t0 / t1 / t3 / t4 / t5) + generatorul constantelor |
| `src/pozeUpload.test.js`, `src/pozeIncarcare.test.js`, `src/pozeUpload.dom.test.jsx` | vitest: logica edge, ajutorul din browser, ecranele reale in jsdom |
| `src/concediiF1b.test.js`, `src/portal/PortalIntrare.dom.test.jsx` | testele existente actualizate (poza din intentie; portalul teren intreaba si `probe_teren_acces`) |

Numarul migrarii: `20270307c` verificat liber in istoria tuturor branch-urilor `origin/*` (20.12).

## 2. Fluxul (de ce doi pasi)

URL-ul semnat de incarcare al Supabase Storage e valabil **2 ore, fix** (API-ul nu are durata). Ca sa respectam "URL scurt (<= 10 min)", tipul
si marimea, poza nu urca direct pe calea finala:

1. **cere** (telefon -> edge -> `fn_poze_upload_cere` CU JWT-ul utilizatorului): poarta (Probe: `probe_teren_acces(true)` + proba planificata /
   in executie; observatie: `fn_portal_angajat_curent()`), cheia de idempotenta, cotele, **id-ul pozei generat de BD**, caile (construite de BD
   din tip + id entitate + id poza; clientul nu trimite nicio cale), termenul = emiterea + 10 minute. Edge-ul semneaza (service_role) un URL de
   incarcare DOAR pe calea de asteptare `poze-incarcare/<probe|observatii>/<entitate>/<poza>.jpg` (un fisier, fara suprascriere).
2. **urcare** (telefon -> Storage, cu tokenul URL-ului).
3. **confirma** (telefon -> edge): `fn_poze_upload_verifica` CU JWT-ul utilizatorului (poarta din nou; obiectul de asteptare exista, a ajuns
   **pana la termen**, marimea = cea declarata, tipul image/jpeg) -> edge-ul citeste octetii (marimea reala, semnatura JPEG), ii copiaza pe calea
   FINALA fara suprascriere -> `fn_poze_upload_incheie` (DOAR service_role) -> sterge obiectul de asteptare DUPA incheierea scrisa.
4. **legarea**: prin RPC-urile EXISTENTE, neschimbate: Probe = calea finala `teren/<proba>/<poza>.jpg` din `probe-citiri` (`probe_teren_poza`:
   forma canonica, obiectul existent, o singura dovada pe cale); observatia = `p_poza` = id-ul pozei (`fn_portal_observatie_depune` construieste
   `observatii/<fisa APELANTULUI>/<poza>.jpg` in `portal-observatii` si cere obiectul). Pe calea finala ajunge DOAR o poza verificata: teren nu are
   Storage deloc, iar `portal-observatii` e inchis tuturor clientilor (politica restrictiva).

## 3. Fisa de securitate a-e (CLAUDE.md pct. 7)

- **(a) Continut extern citit:** poza urcata de utilizator (NU e interpretata: doar marimea, semnatura JPEG, SHA-256) si campurile cererii
  (tip, id-ul probei, cheia, marimea; validate strict, forma exacta, nicio cale / bucket / tip MIME de la client).
- **(b) Ce scrie / face:** prin RPC-uri ca utilizatorul: o intrare in `poze_upload_jurnal`; cu service_role: URL semnat pe calea de asteptare,
  copia verificata pe calea finala (`probe-citiri` / `portal-observatii`), stergerea obiectului de asteptare, incheierea in jurnal. NU leaga
  poza de nimic (legarea o fac RPC-urile existente, ca utilizatorul). Fara mail / SMS / bani / drepturi.
- **(c) Identitate:** RPC-urile cere / verifica ruleaza cu JWT-ul utilizatorului (cheia anon + Authorization): `auth.uid()` + rolul SQL real
  decid in BD. service_role e justificat DOAR pentru Storage (contul teren nu are Storage; bucket-urile noi sunt inchise clientilor) si pentru
  incheiere (EXECUTE doar service_role, verificat si in corp cu `fn_portal_rol_server`), DUPA verificarea octetilor.
- **(d) Cine o porneste:** orice cont logat poate trimite cererea, dar fara dreptul Probe (sau fara identitatea portalului) primeste 403 din BD
  INAINTEA oricarei semnari; cheia anon singura = refuz (fara `sub` / fara EXECUTE pentru anon). `verify_jwt` = true (implicit, NU in NO_JWT),
  dar poarta e in BD. Comutatorul `POZE_UPLOAD_ACTIV` (oprit implicit) = 503 pentru toti.
- **(e) Confirmare umana:** actiunea e a omului (poza aleasa in ecran); nimic automat, nimic citit in fundal. Nu atinge (a)+(b) periculos: nu
  trimite nimic, nu atinge drepturi / bani.
- Variabile (doar nume): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (platforma), `POZE_UPLOAD_ACTIV`, `POZE_UPLOAD_ORIGINE` (CORS).
- La publicare: rand nou in `public.automatizari` + sectiunea din `registru_automatizari` (chat-ul; aici fara acces la BD).

## 4. Migrarea 20270307c (NEAPLICATA)

| Ce | Detaliu |
|---|---|
| bucket-uri | NOI, private: `poze-incarcare` (asteptarea) si `portal-observatii` (pozele observatiilor), ambele 5 MiB si `{image/jpeg}`. `probe-citiri` neschimbat. |
| politici | RESTRICTIVE `TO public`, toate comenzile: `poze_upload_r_obiecte` (storage.objects) si `poze_upload_r_bucketuri` (storage.buckets): niciun rol fara BYPASSRLS nu citeste / scrie / muta / sterge in cele doua bucket-uri, oricare ar fi politicile permisive (proba: peste o politica permisiva LARGA). |
| jurnal | `poze_upload_jurnal`: o intrare pe cerere (autor, rol real, tinta, id poza, caile DERIVATE prin CHECK, marimea, emis / termen = +10 min prin CHECK, numarul de URL-uri emise, starea emis -> confirmat / respins, motivul, SHA-256). RLS activ, fara politici, zero drepturi pentru clienti (tabel + secventa). |
| functii | `fn_poze_upload_cere(tip, calc_id, cheie, marime)`, `fn_poze_upload_verifica(cheie)` (EXECUTE authenticated + teren), `fn_poze_upload_incheie(cheie, rezultat, motiv, sha256)` (EXECUTE service_role). DEFINER, search_path fix. |
| cote | 10 cereri deschise si 100 de cereri / 24 h pe autor, numarate sub lacatul consultativ al autorului (L01). |
| poarta | `fn_portal_porti_lipsa_poze()` = poarta Probe (NEATINSA) + exceptiile exacte (ACL pe intrari complete, amprente pe functiile noi + dependentele directe, forma jurnalului, bucket-urile si politicile). Postconditia: poarta poze dupa = poarta Probe dinainte; EXECUTE pe roluri = inainte + exact cele declarate; teren fara drepturi pe tabele. |
| preflight | 20270307b + 20270307a in forma revizuita (amprentele dependentelor = cele din portile lor; corpul portii Probe = cel din revenirea 20270307b), coloanele Storage, RLS activ, `probe-citiri` existent, bucket-urile noi absente, portile Izometrie verzi. |
| Izometrie | ritualul complet (PRE verde, stampilele calculate, POST verde); detectorul CI nu vede atingere, ritualul e pastrat (politici pe storage.objects). |
| revenire | deriva -> refuz (poarta fara abateri `poze ...` + corpul portii); LOCK NOWAIT pe jurnal INAINTEA verificarii "fara date"; refuz daca exista intrari, obiecte in bucket-urile noi sau observatii cu poza; DROP functii / tabel / politici, randurile bucket-urilor (`storage.allow_delete_query` local); POST: EXECUTE = inainte minus exact cele 3. |

## 5. Regulile L01-L25

- **L01** cote numarate sub `pg_advisory_xact_lock` pe autor; poarta reevaluata DUPA lacat (`fn_poze_upload_cere`); incheierea ia randul FOR UPDATE. Test: `t3 cote`, mutantul "cererea fara cote".
- **L02** jurnalul + starea intr-un RPC; stergerea obiectului de asteptare DOAR dupa incheierea scrisa (`pozeUpload.mjs` respinge / confirma; teste "incheierea esuata: obiectul NU se sterge").
- **L03** n/a (fara lease / derivate).
- **L04** cheie uuid per incercare (client), UNIQUE in BD; aceeasi cheie + alta cerere (autor / tip / tinta / marime) = `POZE_CHEIE_FOLOSITA`; repetarea = aceeasi intrare (t3 cerere).
- **L05** retea / 5xx / 412 = necunoscut -> reluare cu ACEEASI cheie; doar 4xx cu cod `POZE_*` = refuz; cheie noua doar dupa refuzurile care inchid incercarea (`pozeIncarcare.test.js`, DOM "Reincearca").
- **L06** ordinea: lacatul autorului -> randul jurnalului (cere); randul jurnalului (incheie); writer-ul Probe nu ia lacatul autorului (comentariu in migrare).
- **L07** regulile in BD: caile DERIVATE (CHECK), termenul (CHECK), starile (CHECK), drepturile (fara GRANT pe jurnal), bucket-urile inchise (politici restrictive); legarea pe RPC-urile existente.
- **L08** identitatea = `auth.uid()` + rolul SQL real; incheierea = `fn_portal_rol_server`; niciun parametru de identitate; autorul / rolul scrise de server.
- **L09** tinta verificata pe FIECARE cerere (proba existenta si deschisa + dreptul Probe; fisa apelantului pentru observatie); refuz generic.
- **L10** fara secrete noi in cod; erorile brute nu ies (edge-ul intoarce doar coduri `POZE_*`; test "detaliu brut" -> `POZE_CONFLICT`).
- **L11 / L12** n/a (fara extrageri).
- **L13** regexuri ancorate `^...$` pe cai / uuid / sha (edge + client + SQL), teste pozitive si negative (traversare `..`, zero in fata, alta extensie).
- **L14** o tranzactie + postconditii; preflight pe date (bucket-uri, obiecte); revenire cu LOCK inainte de "fara date", refuz la date, testata apply -> rollback -> re-apply (t4).
- **L15** poarta noua versionata (amprente generate, comparate), postconditia = poarta Probe dinainte; deriva vazuta (t1, 13 cazuri).
- **L16** UNIQUE pe `cheie` si pe `poza_id`; caile unice prin derivare din `poza_id`.
- **L17** termenul = timestamp exact (`expira_la`), comparat cu `created_at` al obiectului (ora serverului).
- **L18** eroare != gol: `POZE_NEINCARCATA` (412, necunoscut) != refuz != neactivat (503); ecranul arata mesajul, nu "nicio poza".
- **L19** o singura definitie: poarta Probe = `probe_teren_acces`, observatia = `fn_portal_angajat_curent`; forma caii = cea din `probe_teren_poza` / CHECK-ul observatiei (test static de paritate).
- **L20** caile legitime testate (ERP + teren, observatie teren + ERP, reluare, idempotenta) + refuzurile (viewer, fara modul, fara sesiune, fisa inactiva, cont teren pe authenticated, proba inchisa).
- **L21 / L22** n/a (fara AI).
- **L23** n/a (fara liste).
- **L24** ecranul Probe: referintele de reluare (`retained`) pe componenta; butonul Probe: generatie + ecran viu; observatia: `viuRef` inainte de orice setare de stare.
- **L25** oracolul = RPC-urile EXISTENTE de legare rulate real (PGlite), Storage simulat ca serviciul; roluri reale NOSUPERUSER; mutantii prinsi pe abaterea PROPRIE (23 de mutanti).

## 6. Deviatii / decizii proprii (de confirmat)

1. **Doi pasi + bucket de asteptare** (sectiunea 2): singura cale de a impune 10 minute cu URL-urile Supabase (2 ore fixe), fara sa atingem
   RPC-urile de legare deja aplicate / amprentate. URL-ul semnat in sine ramane valabil 2 ore pe calea de ASTEPTARE, dar o incarcare dupa 10 minute
   e respinsa la confirmare si nu ajunge pe calea finala.
2. **Bucket-ul `portal-observatii` il creeaza migrarea** (F1a doar il citea). Daca exista deja pe productie, migrarea REFUZA (decizie).
3. **Politicile restrictive** pe `storage.objects` / `storage.buckets` (neceruta explicit, aparare: o politica permisiva larga a altui modul nu le
   deschide). Consecinta: **HR nu poate inca vedea poza observatiei** (nici direct din Storage): afisarea = pas separat (URL semnat de citire, cu
   dreptul HR verificat), nelivrat aici.
4. **Butonul Probe in portalul contului teren** (punctul 4 din raportul opt-in): livrat acum, ascuns daca serverul nu confirma dreptul.
5. **Orfanii**: un obiect urcat si neconfirmat ramane in `poze-incarcare` (inchis clientilor). Curatenia (de ex. zilnica, > 24 h) = automatizare
   separata, nelivrata.
6. **Probe pe calea ERP neschimbata** (brief: "poate ramane"); ERP-ul nu foloseste functia.

## 7. Inainte de aplicare / publicare (pentru coordonatoare)

Ordinea: 20270307a -> 20270307b -> **20270307c** (proba pe clona: apply -> rollback -> re-apply) -> publicarea `poze-upload` (verify_jwt implicit)
-> `POZE_UPLOAD_ORIGINE` -> UI (merge) -> `POZE_UPLOAD_ACTIV = da`. De probat la publicare, pe proiectul de test (nu se poate local):
- incarcarea prin URL semnat trece de politica restrictiva (serviciul Storage o face fara RLS) si pune `metadata = {size, mimetype}`;
- `createSignedUploadUrl` fara upsert refuza a doua incarcare pe aceeasi cale (409 la client = "exista deja");
- copia si stergerea cu service_role; `download` intoarce exact octetii urcati.

## 7b. Runda 2 (Jakarinos r1 NO-GO: 2 x P1, 3 x P2)

| Constatare | Corectie |
|---|---|
| P1 reluarea blocata cand urcarea a reusit, dar raspunsul s-a pierdut (semnarea refuza calea ocupata; dupa 10 min `POZE_EXPIRATA` desi poza ajunsese la timp) | `fn_poze_upload_cere`: daca obiectul de asteptare al cheii exista -> `incarcat` (fara URL nou, si dupa termen); edge-ul nu mai semneaza; clientul trece direct la `confirma`, unde verificarea decide termenul. Teste: PGlite (`incarcat`, si dupa termen + verificarea il accepta), edge, client; mutantul "cererea fara incarcat". |
| P1 cursa cere / incheie: citire neblocata + UPDATE fara rezultat -> `POZE_STARE` -> cheie noua | `fn_poze_upload_cere` blocheaza randul (`FOR UPDATE`, dupa lacatul autorului) inaintea deciziei; `POZE_STARE` = necunoscut (edge + client, aceeasi cheie). Proba **PostgreSQL 17 real, doua sesiuni**: `scripts/portal/test_poze_concurenta_pg17.sh` (C1 respins / C2 confirmat concurent, C3 cota, C4 sesiune expirata in asteptare, C5 control): 0 abateri; mutantul fara blocare pica pe C1 (`POZE_STARE`) si C2. |
| P2 JPEG doar pe markerii de capat (`FFD8FFD9` acceptat) | verificare STRUCTURALA: segmente cu lungimi coerente, cadru SOF0-2 (precizie 8 / 12, 1..12000 x 1..12000, 1-4 componente, lungime exacta), SOS coerent, date de scanare, EOI; cazul din review si 11 variante respinse. **DECIZIE**: decodarea completa a pixelilor cere o biblioteca noua in edge (de ex. un decodor JPEG) - nu am adaugat-o fara acord. |
| P2 respingerea stergea fara raspunsul complet al incheierii | stergerea doar cu `stare = respins`, acelasi motiv, aceeasi poza; altfel necunoscut, nimic sters (test cu 5 raspunsuri incomplete). |
| P2 eroarea la verificarea accesului Probe ascunsa ca "fara drept" (L18) | `stareAccesProbe`: da / nu / eroare; eroarea = mesaj distinct + "Reincearca" (accesul ramane inchis); test DOM. |

**Verdicte Jakarinos:** r1 NO-GO (2da0aa55) -> **r2 GO pe 77a2dddf** (fara P0 / P1; P1-1, P1-2, P2-4, P2-5 inchise). P2-3 ramane PARTIAL,
acceptat ca DECIZIE: validarea JPEG e un filtru structural preliminar (se opreste la primul SOS; nu compara componentele SOS cu SOF si nu parcurge
datele de scanare pana la EOI). Intarire posibila fara biblioteca noua: corespondenta SOF / SOS + parcurgerea markerilor pana la EOI (PR separat);
garantia "imagine decodabila" cere un decodor (biblioteca noua in edge = decizia ownerului). Logurile: paw-data/out/rocky_poze_upload_jak_r1..r2.log.

## 8. Teste

- PGlite (`node scripts/pglite/test_poze_upload_local.mjs`): **134 OK / 0 NU** (t0 refuzuri 13, t1 drepturi + poarta + 13 derive, t3 7 grupuri
  de comportament, t4 revenire + 7 refuzuri, t5 25 de mutanti: comportament pe abaterea proprie + poarta + postconditie; cel de concurenta e
  prins de poarta aici si de proba PG17).
- PostgreSQL 17.6 real, doua sesiuni (`PG_BIN=/c/Users/Public/pgsql/bin LOCALE=C bash scripts/portal/test_poze_concurenta_pg17.sh`): 0 abateri;
  cu `POZE_MUTANT=1`: 3 abateri (C1 / C2), cum trebuie.
- vitest: `pozeUpload.test.js` 32, `pozeIncarcare.test.js` 17, `pozeUpload.dom.test.jsx` 7 (jsdom), testele portal / Probe actualizate verzi;
  suita completa: 521 de fisiere verzi, 1 esec cunoscut doar local (`scripts/noduri_cuplare_import_sql.test.js`, CRLF, neatins).
- `npx vite build` OK; detectorul Izometrie OK; validatorul runnerului accepta migrarea si revenirea.
