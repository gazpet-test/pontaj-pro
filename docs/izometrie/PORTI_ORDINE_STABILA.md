# 20270202a - ordinea stabila a amprentei Izometrie

Implementat numai in worktree. Nicio conexiune la o baza externa, credentiale, commit, push sau deploy.
Raportul este aici, nu in `C:\Users\Public\paw-data\out`, deoarece instructiunea explicita cere scriere numai in worktree.
Lectii citite inainte de implementare: `C:\Users\Public\paw-data\brief\_LECTII_REVIEW.md` (L01-L25).

Numar verificat prin `git for-each-ref` + `git ls-tree -r --name-only` pe TOATE referintele locale `refs/remotes/origin/*`.
Singurul prefix 202702 existent: `20270201a_ctc_citire_proiect_carte.sql`, pe origin/HEAD, origin/main si origin/ctc/s0-citire-proiect.
`20270202a` este liber in referintele disponibile. Fara fetch; starea remote ulterioara acestor referinte nu este cunoscuta.

Sursa reala din repo este CREATE din `20261102a_izometrie_e2a_registru.sql:373`, nu un CREATE OR REPLACE ulterior:
scanarea tuturor migrarilor anterioare gaseste numai aceasta definitie. `20261230a` verifica MD5-ul ei, dar rescrie numai `fn_izo_porti_lipsa()`.
Generatorul si testul Vitest verifica independent aceasta provenienta. Corpurile sunt normalizate LF, ca in reconciliere; MD5 pe prosrc UTF-8:

| Corp | MD5 |
| --- | --- |
| vechi | `ad3b94b0eb39955db07e6ec1bd5b5e8f` |
| nou | `4f206071f104bbd581c25fcbe4dbb5f4` |

Exact doua modificari: `ORDER BY g.tgname, g.tgrelid::regclass::text` si `ORDER BY p.polname, p.polrelid::regclass::text`.
Nicio modificare la corpurile E3/E3b/E4/E4b. Cele cinci stampile se recalculeaza DUPA corp, inclusiv in revenire.
Owner-ul postgres, SECURITY DEFINER, search_path, STABLE, limbajul si tipul sunt cerute in PRE; toate metadatele pg_proc, inclusiv ACL, sunt comparate exact PRE/POST.
Nu se executa GRANT/REVOKE/ALTER OWNER in artefacte. Restul functiilor si comentariilor se compara bidirectional; protocolul L15 global verifica tot catalogul.

Fisiere livrate (toate noi, exceptand `.gitattributes`, unde sunt adaugate doar regulile LF):

- `supabase/migrations/20270202a_izometrie_porti_ordine_stabila.sql`: PRE, corp nou, cinci stampile, POST; plafon standard 5000 ms.
- `supabase/revenire/20270202a_izometrie_porti_ordine_stabila_ROLLBACK.sql`: corp vechi verbatim, cinci stampile recalculate, aceleasi garzi; 2000 ms.
- `supabase/tests/20270202a_izometrie_porti_ordine_stabila_dryrun.sql`: doua tabele temporare, triggere/politici omonime, schimbari semantice detectate, ordine stabila, ROLLBACK.
- `supabase/tests/20270202a_izometrie_porti_ordine_stabila.l15.obiecte.tsv`: exact `functie public.fn_izo_porti_definitii()` / `schimbat`.
- `scripts/izometrie/reconciliere/gen_20270202a.mjs`: generator reproductibil; protocol extras din migrarea aplicata 20261230a, fara editarea ei.
- `scripts/pglite/test_izometrie_porti_ordine_local.mjs`: comportament, garzi, catalogul L15 real, revenire/reaplicare, mutanti.
- `src/izoPortiOrdine.test.js`: provenienta, exact doua diferente, MD5, revenire verbatim, protocol, generator, LF/BOM.
- `.gitattributes`: LF pentru artefactele noi; acest raport.
- `docs/cdx_porti_ordine.md`: raportul.

Rezultate executate:

| Comanda / proba | Rezultat |
| --- | --- |
| `node scripts/izometrie/reconciliere/gen_20270202a.mjs --verifica` | PASS, cele doua SQL identice cu generatorul |
| `node scripts/pglite/test_izometrie_porti_ordine_local.mjs` | PASS, 58 verificari, PGlite 0.6.1 / `SELECT version()` raporteaza PostgreSQL 19.0 WASM |
| Vitest: `src/amprentaGlobalaL15v2.test.js`, `src/izoPortiReconciliere.test.js`, `src/izoPortiOrdine.test.js` | 3 fisiere PASS; **60/60 teste reusite**, inclusiv comparatorul shell cu mutanti (154.93 s total) |
| Vite build | PASS, Vite 5.4.21; 1399 module, 11.31 s; avertismente de dimensiune chunk / importuri statice si dinamice mixte |
| `python -X utf8 -B scripts/livrare_validator.py <migrare> reg_0123456789abcdef --plafon-tranzactie-ms 5000` | OK, 4 instructiuni |
| Acelasi validator pe revenire, plafon 5000 | OK, 4 instructiuni |

Vitest si Vite au fost invocate direct cu Node (echivalentul comenzilor npx), cu un preload local din `.tmp` care fixeaza `os.homedir()` in worktree:
mediul restrictionat raporta `uv_os_homedir ENOMEM`. `npm ci` nu a putut descarca dependente (EACCES retea); s-au copiat dependente locale existente,
iar PGlite s-a extras din cache-ul npm local, fara schimbari in package.json / package-lock.json. Validatorul Python necesita UTF-8 pentru mesajele romanesti.
Prima rulare Vitest a avut 59 PASS si un skipIf pentru Bash absent din PATH. Rerularea cu Git Bash in PATH a incheiat cu **60 PASS**;
comparatorul shell singur a durat 154.324 s. S-a incercat oprirea procesului la finalul asteptarii, dar procesul era deja incheiat normal (exit 0).
Compararea reala a catalogului L15 pe WASM este probata separat in cele 58 de verificari PGlite. TMPDIR al rerularii a fost fixat in worktree.

Proba independentei fata de ordinea fizica foloseste corpul INTREG, nu un string_agg simplificat. Corpul vechi ESUEAZA explicit la aceeasi asertiune de stabilitate:
dupa DISABLE/ENABLE pe unul dintre cele doua triggere omonime, hash-ul trece din `ddc0a8f60776fdad2e25016339464628` in `103a84ea43c5689ba3613057ffac5688`.
Corpul nou ramane `4bcc19fe620be3e513a63bd805674782` inainte/dupa. CTID-urile dovedesc reordonarea fizica; o dezactivare efectiva ramane detectabila.
Pentru politici este probata separat rescrierea prin ALTER POLICY false/true. Probele comparative opresc local indexscan/bitmapscan,
pentru a expune ordinea heap-ului; un plan cu index poate masca defectul vechi. Dry-run-ul si livrarea sunt executate cu planificarea implicita.

Mutanti prinsi: fiecare ORDER BY eliminat (atat prin MD5 POST, cat si comportamental cu corpul mutant instalat), stampila E2a omisa,
stampila E4b omisa, owner PRE/POST gresit, ACL POST gresit, comentariu strain, tabel strain (prins de catalogul global L15 real), revenire fara stampila / cu owner gresit.
Sunt probate refuzurile fara marcaj/plafon/global, cu tabel global din tranzactia precedenta, stampila falsa, corp vechi diferit, catalog schimbat,
reaplicare directa si revenire inainte de aplicare. Apply -> rollback -> re-apply reface exact corpurile, metadatele, ACL-urile si stampilele;
E2a/E4b isi schimba amprenta, iar E3/E3b/E4 raman identice. Diferenta catalogului global real este exact lista L15 de un obiect.

Ultima masuratoare: apply + doua citiri ale catalogului L15 = **140.7 ms**; rollback + doua citiri = **130.3 ms** pe fixture.
Se pastreaza 5000 ms; fara `--plafon-extins`, deci `src/amprentaGlobalaL15v2.test.js` nu a fost modificat.
Aceste numere NU dovedesc timpul pe catalogul complet, sub concurenta, sau functionarea timerului PostgreSQL in WASM.

| Regula | Aplicare / dovada |
| --- | --- |
| L01 | n/a |
| L02 | Tranzactie unica a runnerului; testul `runner()` la linia 60 face BEGIN/COMMIT sau ROLLBACK la orice eroare. |
| L03 | n/a |
| L04 | n/a |
| L05 | n/a |
| L06 | Ordinea lock-urilor documentata in migrare/revenire la linia 11: advisory al runnerului, apoi lock-uri obiect; fara lock-uri de rand noi. Concurenta reala neprobata. |
| L07 | n/a |
| L08 | n/a |
| L09 | n/a |
| L10 | n/a; nicio credentiala citita sau folosita. |
| L11 | n/a |
| L12 | n/a |
| L13 | Delimitare dollar-quote in generator; refuz pe MD5 vechi neasteptat / numar diferit de aparitii (gen_20270202a.mjs:20). Regex ancorate pentru stampile si marker global, mostenite din protocol; mutanti negativi in test. |
| L14 | Migrare/revenire prin runner in tranzactie unica, PRE/POST (SQL:15/125); dry-run BEGIN/ROLLBACK (liniile 3/36). Apply -> rollback -> re-apply si refuzuri cu stare neschimbata in PGlite. Nicio modificare de date. |
| L15 | Lista un singur obiect; query-ul REAL din amprenta_globala_v2.sql folosit in test la linia 46, comparat cu allow-list. Full pg_proc + comentarii PRE/POST; mutantul cu tabel strain este refuzat de L15. |
| L16 | n/a |
| L17 | n/a |
| L18 | IS DISTINCT FROM si verificare explicita NULL pentru stampile/corp/gate; valori lipsa nu devin succes (migrare:45/64/71/125, testele de refuz). |
| L19 | Un singur generator pentru cele doua SQL, test de paritate la src/izoPortiOrdine.test.js:56. Protocol preluat din 20261230a; catalogul global din definitia comuna existenta. |
| L20 | Apply legitim, rollback, reaplicare si dry-run, plus refuzuri PRE/POST/mutanti: test PGlite:121. Schimbarile semantice ale triggerelor/politicilor continua sa schimbe hash-ul. |
| L21 | n/a |
| L22 | n/a |
| L23 | n/a |
| L24 | n/a |
| L25 | Corp asteptat refacut independent din sursa veche + exact doua schimbari; fixture comun cu poarta E2 reala, apel ca postgres conform runnerului, ACL realist pentru functia tinta. Regressiile Vitest cerute au trecut. Limite mai jos. |

Limite / intrebari deschise:

- Nicio citire live: corpul curent este dedus exclusiv din repo; PRE refuza orice corp diferit de cel analizat.
- PGlite 0.3.14 are pg_locks gol si nu poate trece garda nemodificata; 0.2.17 nu poate evalua catalogul L15 comun (lipseste co.colllocale).
  Testul complet a trecut cu 0.6.1, fara shim sau slabirea garzilor SQL. PostgreSQL 17 real NU a fost rulat, conform interdictiei de conectare.
- Baza sintetica reutilizeaza configuratia reconcilierii: E2 si cele cinci functii de definitii sunt reale; E3/E3b/E4 lipsa verifica doar stampile in fixture.
  Nu reprezinta toate obiectele/migrarile/datele productiei. Sunt necesare ulterior validarea pe clona PG17 si masurarea runnerului complet.
- Nu s-a generat un manifest `.l15.tsv` pretins de productie: numai lista revizuita ceruta si proba ei locala. Manifestul de livrare trebuie obtinut pe clona.
- Revenirea reintroduce deliberat ordinea veche instabila; recalculeaza stampilele pentru catalogul prezent, fara restaurarea unor valori de productie necunoscute.

## Proba pe clona 176 (chat 4b, 04.12.2026)
- Revenirea fusese generata cu plafonul 2000 ms; runner-ul accepta amprenta globala L15 v2 doar cu 5000 ms, deci revenirea ar fi fost refuzata pe productie. Corectat in generator (plafon 5000 si pentru revenire), testele vitest / PGlite actualizate.
- Ciclul real pe clona (PG17, catalogul real, runner-ul oficial): manifest = lista revizuita (1 obiect) -> aplicare (porti VERZI, corp 4f206071) -> stabilitate pe catalogul real: DISABLE / ENABLE ALWAYS pe a0_izo_dosar_imuabil si a0_izo_dosar_truncate (triggere omonime pe mai multe tabele) = amprenta neschimbata, porti VERZI -> revenire (corp ad3b94b0, porti VERZI) -> istoric curatat -> GLOBAL final = GLOBAL initial (2249c4b6). Scripturile: claude-tasks\porti_clona.
- Proba cu ROLLBACK pe PRODUCTIE (04.12.2026 ~17:00) a depasit plafonul de 5000 ms (doar citirea amprentei globale ~1,3 s pe productie; nimic comis). Migrarea trece pe plafonul EXTINS 15000 (fereastra 16:00-06:00, --plafon-extins, inscrisa in src/amprentaGlobalaL15v2.test.js); revenirea urmeaza regula clasei: 2000 ms FARA amprenta globala (ca 20270125a). Ciclul pe clona refacut cu noile artefacte: PASS (aplicare 2,1 s, stabilitate, revenire, GLOBAL final = initial).
