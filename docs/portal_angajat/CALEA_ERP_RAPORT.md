# Portal angajat - CALEA ERP: raport (Concediu + Observatii din /m si pentru conturile ERP)

Autor: Rocky (redari@), 20.12.2026. Decizia lui Razvan (20.12): portalul /m trebuie sa mearga SI pentru angajatii care au deja cont ERP
(spec v7 sectiunea 2 pct. 7 / D6), fara cont nou si fara a transforma contul ERP in "teren". Brief: `rocky_portal_calea_erp`.
Stare: **PR draft, NIMIC aplicat, nimic deployat, niciun mesaj trimis, nicio schimbare de drepturi pe user_module_access / is_owner / roluri,
hook-ul Auth neatins.**

## 1. Fisiere

| Fisier | Ce e |
|---|---|
| `supabase/migrations/20270307a_portal_calea_erp.sql` | migrarea (NEAPLICATA, prin runner) |
| `supabase/revenire/20270307a_portal_calea_erp_ROLLBACK.sql` | revenirea (NEAPLICATA) |
| `supabase/tests/20270307a_portal_calea_erp_schelet.sql` | schelet de proba: indicele unic real pe profiles, CHECK tip_cont, doua functii DEFINER de proba (alta cale) |
| `scripts/pglite/portal_erp_baza.mjs`, `scripts/pglite/test_portal_erp_local.mjs` | proba PGlite (t0 / t1 / t3 / t4 / t5) + fixture-ul PG17 |
| `scripts/portal/erp_amprente.mjs` | generatorul constantelor de amprenta ale portii ERP (`--verifica`) |
| `scripts/portal/test_erp_concurenta_pg17.sh` | proba PostgreSQL 17 real, doua sesiuni (cazul l) |
| `src/AppMobilManageri.jsx`, `src/portal/portalLogica.js`, `src/portal/portalClient.js` | butonul "Portalul meu" pentru conturile ERP + clientul portalului legat de cont |
| `src/portal/portalCaleaErp.test.js`, `src/appMobilPortalErp.dom.test.jsx` | vitest: logica, statice fata de migrare, ecranul real /m in jsdom |

Numarul migrarii: `20270307a` reverificat pe toate cele 697 de branch-uri `origin/*` (20.12): liber; ultimul existent `20270306c`.

SHA-256 (LF), pe head-ul cu GO (3beb367d):
- `supabase/migrations/20270307a_portal_calea_erp.sql` 8cf19c4bd210913f4ae78d7e97bc137c4691bd5c733bbf42dec6de340262d0df
- `supabase/revenire/20270307a_portal_calea_erp_ROLLBACK.sql` b3780860f37899c3bbcfedc874f074567410e71aaeaf103ea71df6509d7cb898
- `supabase/tests/20270307a_portal_calea_erp_schelet.sql` 84b76eb9b12c02c7e47171ffc5e8cbf1f49e67d3e6e2c944df4f6f5fecc37613

## 2. Ce face migrarea 20270307a (NEAPLICATA)

| Punct brief | Ce s-a facut |
|---|---|
| A1 identitatea | `fn_portal_angajat_curent()` redefinita (aceeasi semnatura, DEFINER, STABLE, search_path fix, EXECUTE doar postgres). **Calea se alege din date**: orice rand `conturi_teren` al lui `auth.uid()` (ORICE stare) sau un cont neclasificat `'erp'` in `conturi_tip` -> EXCLUSIV calea teren, corpul F1c (eligibil + sesiunea de 15 minute + stare `activ`) plus rolul SQL real `teren`. Altfel **calea ERP**: rolul SQL real `authenticated` (`current_setting('role')`), cont nerevocat (`fn_identitate_revocata`), `profiles.id = auth.uid()` cu `employee_id` NOT NULL, `tip_cont` NULL / `angajat`, `role <> 'teren'`, un singur profil pe fisa, `fn_portal_angajat_eligibil(fisa)`, fara alt cont teren VIU (activ / in_creare) pe aceeasi fisa. Orice altceva = 42501 `PORTAL_ACCESS_DENIED`. Niciun employee_id din parametri. |
| A1 15 minute | **Pe calea ERP NU exista poarta de 15 minute**: sesiunea ERP (JWT-ul GoTrue al contului ERP, cu refresh-ul si deconectarea lui) e propria ei garantie. Poarta de 15 minute ramane neschimbata pe calea teren. |
| A2 drepturi | `GRANT EXECUTE` pe cele 6 RPC-uri catre `authenticated` (teren pastrat; PUBLIC / anon / service_role tot fara). `fn_portal_acces_disponibil()` (NOUA): `true` doar daca identitatea ar reusi acum, altfel `false`; nu arunca (EXCEPTION WHEN OTHERS); EXECUTE authenticated + teren. Nicio drept nou pe tabele. Postconditia: drepturile EXECUTE ale lui authenticated / teren in public dupa = inainte + EXACT functiile declarate. |
| A3 rutarea | `fn_portal_ruta` neatinsa (F1a). Cazurile pilotului testate (sectiunea 5). |
| A4 poarta | `fn_portal_porti_lipsa_erp()` = poarta F1c NEATINSA + exceptiile exacte: ACL `{authenticated, postgres, teren}` (DEFINER, postgres, search_path) pe cele 6 RPC-uri + disponibilitate; amprentele celor 3 functii redefinite si ale dependentelor caii ERP (`fn_portal_acces_disponibil`, `fn_portal_angajat_eligibil`, `fn_identitate_revocata`, `fn_teren_eligibil`); indicele `uniq_profiles_employee_id` exact; poarta insasi INVOKER fara EXECUTE client. Portile E1 / F1 / F1c NU se modifica. Postconditia: poarta ERP dupa = poarta F1c inainte. Generator: `node scripts/portal/erp_amprente.mjs [--verifica]`. |
| A5 revenirea | **Inainte de orice schimbare** (Jakarinos r1 / r2 P2): corpul portii ERP = cel instalat (md5 generat) si poarta fara nicio abatere `erp ...` (amprentele functiilor, ACL-urile pe intrari complete, indicele); altfel refuz, nimic suprascris. Apoi REVOKE de la authenticated, DROP la cele 2 functii noi, corpurile F1c / F1a VERBATIM, amprentele + ACL-urile verificate la final. **Datele raman** (cereri / observatii create pe calea ERP: sunt cereri reale, cu jurnal; HR le vede si le decide; angajatul ERP nu le mai vede din portal); revenirea le numara (NOTICE agregat) si NU refuza. Coordonarea DDL pana la COMMIT: lacatul consultativ global al runner-ului. |
| ACL | Toate comparatiile ACL (preflight, poarta, revenire) sunt pe intrari COMPLETE: beneficiar, grantor, drept, optiune de delegare (un `WITH GRANT OPTION` adaugat ulterior = deriva). |
| B. UI | Portalul ERP are clientul LUI (`creeazaClientPortalErp`, `src/portal/portalClient.js`): la FIECARE cerere trimite tokenul sesiunii ERP DOAR daca e al contului cu care s-a deschis portalul (verificarea si folosirea = acelasi token); altfel nimic nu pleaca (401 local, intentia ramane in registrul contului). La schimbarea contului sesiunii clientul se inchide definitiv si portalul dispare; un raspuns de disponibilitate intarziat nu mai deschide nimic. Fara ascultatorul de schimbare a contului sau fara client = fara portal (fail-closed). |

Preflight (fapte reverificate, nu presupuse): coloanele citite, indicele unic `uniq_profiles_employee_id` (definitia exacta), corpurile
`fn_teren_eligibil` / `fn_portal_angajat_eligibil` / `fn_identitate_revocata` / `fn_concediu_este_hr`, amprentele F1c / F1a ale celor 3
functii redefinite si a sesiunii de 15 minute, corpurile portilor E1 / F1 / F1c, ACL-ul celor 6 RPC-uri = `{postgres, teren}`.

## 3. Deviatii fata de brief (de confirmat)

1. **Doua functii existente REDEFINITE in plus fata de identitate** (brief: "nicio alta functie noua" - nu sunt noi, dar sunt schimbari).
   Codul real le cerea, altfel calea ERP nu functiona:
   - `fn_hr_cereri_stare` (trigger-ul de stare F1a): depunerea din portal (`sursa = 'portal'`) si anularea proprie cereau un rand
     `conturi_teren` activ, deci un cont ERP ar fi fost refuzat la depunere (CONCEDIU_CREARE_REFUZATA) si la anulare. Acum: identitatea
     portalului a fisei (`fn_portal_angajat_curent() = fisa cererii`). Restul corpului VERBATIM (testul static compara linie cu linie: doar
     cele doua verificari inlocuite). Pe calea teren devine putin MAI stricta (cere si sesiunea de 15 minute, pe care RPC-ul o verifica oricum).
   - `fn_portal_observatie_depune` (F1a): cazul (e) din brief ("fara a se notifica pe sine") nu se tinea: un owner in copie / un HR
     singurul `preia` isi primea propria observatie. Acum autorul (contul curent si orice profil al fisei lui) iese din destinatari, iar un
     `preia` care e chiar autorul nu conteaza (notificarea merge atunci la ceilalti owneri). Restul corpului VERBATIM.
2. **Conditii in plus pe calea ERP** (mai stricte decat brief-ul): `conturi_tip = 'erp'` (aceeasi clasificare pe care o foloseste hook-ul cand
   va fi activat; un cont `neaprobat` / fara rand ramane pe calea teren = refuz), `profiles.role <> 'teren'`, si nicio legatura ambigua
   (fara cont teren VIU pe aceeasi fisa; spec 2.7 "doar legaturi neambigue"). Un cont teren revocat pe aceeasi fisa NU blocheaza calea ERP.
3. **Rolul `teren` cerut explicit pe calea teren**: pana acum il garanta ACL-ul (doar teren avea EXECUTE); dupa GRANT-ul catre authenticated
   un cont teren ar fi putut apela RPC-urile cu rolul authenticated (hook-ul e neactivat azi). Comportamentul ramane identic cu azi.
4. **Revenirea nu refuza cand exista date create pe calea ERP** (brief: "NU: datele raman"): le numara si le lasa.
5. **UI: client separat pentru portalul ERP** (brief: "ecranele existente se refolosesc neschimbat" - ecranele DA, neschimbate; dar primesc
   un client legat de cont, nu clientul ERP comun - Jakarinos r1 P1). Fisier atins in plus: `src/portal/portalClient.js`.
6. `fn_portal_acces_disponibil` "nu arunca": refuzurile / erorile identitatii devin `false`; anularea cererii si assert-urile NU sunt prinse,
   intentionat (Jakarinos Q5).

## 4. Fisa de securitate a-e (schimbare de identitate, nu automatizare noua)

| | Calea ERP a portalului |
|---|---|
| (a) continut extern citit | textul observatiei scris de angajat (DATE: se salveaza si se afiseaza ca text, nu autorizeaza nimic), ca in F1a |
| (b) ce scrie / face | DOAR cereri de concediu proprii, observatii proprii, jurnale si notificari INTERNE in ERP (fara mail / SMS); nu atinge pontajul, bani, drepturi |
| (c) identitate | DEFINER postgres, search_path fix; identitatea = `auth.uid()` + rolul SQL real. **Acum DOUA surse**: `conturi_teren` (rolul teren, cu sesiunea de 15 minute) SAU profilul ERP legat de fisa (rolul authenticated); fara service_role |
| (d) cine poate apela | orice cont autentificat ELIGIBIL (ERP aprobat, legat neambiguu de o fisa activa; sau teren activ cu sesiune), DOAR pe datele PROPRII (fisa lui); anon / service_role: fara EXECUTE |
| (e) confirmare umana | aprobarea concediului ramane la MP / HR (nimeni pe propria cerere, impus de trigger-ul de stare); corectura pontajului doar prin tichetul HR existent |

## 5. Ce s-a rulat

- **PGlite 0.4 (PostgreSQL 17.5)**, `node scripts/pglite/test_portal_erp_local.mjs` (postgres NOSUPERUSER, roluri Supabase, securizarea reala,
  F1a + F1c aplicate prin runner):
  - t0: validatorul runnerului accepta ambele fisiere; refuzuri: fara marcaj, ACL deja schimbat, fara indicele unic, a doua aplicare, fara F1c.
  - t1: poarta ERP dupa = poarta F1c dinainte; poarta F1c (neatinsa) vede EXACT abaterile declarate (17); EXECUTE exact; teren fara tabele;
    proprietatile functiilor; `erp_amprente --verifica`.
  - t3 (comportament, asteptarile din brief): **identitate** (f) profil fara fisa / fisa inactiva / incetata azi, (g) ban / inchidere,
    (h) tip_cont extern / test / sistem, (i) cont teren revocat si in_creare (nu cad pe calea ERP), cont neaprobat, legatura ambigua, rolul
    teren in profil, (j) anon / service_role / fara JWT, rolul real (contul ERP cu rolul teren / fara SET ROLE -> refuz), eligibilitatea la
    fiecare apel (incetare / ban / declasificare dupa ce a mers); **rutare** (a) MP-ul insusi -> `hr_mp_indisponibil`, nu-si decide cererea,
    (b) fara pontaj -> `hr_fara_pontaj`, (c) owner -> MP din pontaj, pasul HR doar de ALT owner, (d) HR nu decide pe propria cerere, alt HR
    da; idempotenta, anularea proprie pe calea ERP; **observatii** (e) owner (copie) si HR (singurul preia) nu se notifica pe sine, seful de
    santier ca in F1a, HR nu-si preia observatia; **izolare** (k) liste, anulare, observatii, sold; **regresia teren** (activare C + login +
    sesiune reala F1c: merge cu rolul teren + sesiune; fara sesiune / cu rolul authenticated -> refuz); **trigger-ul** pe o alta cale DEFINER
    (cerere pentru alta fisa / cont banat / anulare de catre altul -> 42501); **unicitatea** (indicele lipsa + doua profiluri -> refuz).
  - t4: aplicare -> date pe calea ERP -> revenire -> stare F1c identica (corpurile + ACL-urile tuturor functiilor, relatiile, poarta F1c),
    datele raman, reaplicare, refuz fara marcaj / a doua revenire; DERIVA dupa aplicare (corp schimbat pe fiecare din cele 5 functii, GRANT nou,
    WITH GRANT OPTION pe un beneficiar existent) -> revenirea refuza, modificarea ulterioara ramane. Total: 59 OK, 0 NU.
  - t5: **19 mutanti** ai migrarii (tip_cont, revocare, eligibilitate, cont teren revocat pe calea ERP, rolul authenticated, clasificarea erp,
    unicitatea, contul teren viu, rolul teren in profil, rolul teren pe calea teren, sesiunea de 15 minute, disponibil mereu adevarat,
    trigger fara identitate la depunere / anulare, autorul notificat, autorul ca preia, GRANT pe alta functie, disponibil pentru anon,
    identitatea executabila de authenticated): **toti prinsi de comportament SI de poarta / postconditie**.
- **PostgreSQL 17.6 REAL** (cluster efemer local, `scripts/portal/test_erp_concurenta_pg17.sh`): E1-E5 = ban / incetarea fisei / ban pe
  observatie / ban pe anulare / declasificare comise CAT TIMP apelul ERP asteapta lock-ul (dovedit in `pg_stat_activity`) -> 42501, nimic
  scris; E6 control (A elibereaza fara schimbari) -> reuseste. Mutantul de concurenta (observatia fara reverificare dupa lock-uri,
  `ERP_MUTANT=1`) -> scriptul pica exact pe E3.
- vitest: `src/portal/portalCaleaErp.test.js` (butonul doar la `true`; GRANT-ul ERP = GRANT-ul teren = `RPC_ANGAJAT`; revenirea retrage exact;
  paritatea corpurilor VERBATIM; clientul legat cu SDK-ul REAL si transport fals: token al altui cont / fara sesiune / token stricat -> nimic
  trimis; cererea pornita care asteapta, contul schimbat A -> B, apoi continua -> nimic trimis (bariera + control pozitiv); inchis in timpul
  citirii tokenului -> nimic), `src/appMobilPortalErp.dom.test.jsx` (ecranul REAL /m in jsdom cu clientul REAL legat: butonul apare la `true`,
  nu apare la false / 403 / null / "true" text / retea cazuta; deschis = Concediu + Observatii, doar RPC-urile angajatului, toate cu tokenul
  contului, nicio citire de tabel; A -> B cu portalul deschis -> portalul dispare, nicio cerere cu B; raspuns intarziat dupa A -> B -> fara
  buton; fara ascultator -> fara portal; contul teren nu intreaba nimic). Suita completa: 516 fisiere verzi (singurul esec,
  `scripts/noduri_cuplare_import_sql.test.js`, e cunoscut doar local: shebang + CRLF, fisier neatins).
- `npx vite build`: OK. Detectorul portilor Izometrie (`scripts/izometrie/porti_regula.mjs`, CI): OK.

**NU s-a putut rula**: proba pe clona de productie prin runner (apply -> rollback -> reapply) - o face coordonatoarea. Numarul real de conturi
care trec pe calea ERP (NOTICE-ul migrarii il arata, agregat, la aplicare).

## 6. De stiut inainte de pilot (coordonatoarea / Razvan)

- Cele 4 conturi ERP ale pilotului trebuie sa aiba `conturi_tip = 'erp'` (clasificarea aprobata din 18a), profilul legat de fisa lor activa,
  `tip_cont` gol / `angajat`. Daca unul nu trece, butonul nu apare (fara eroare); verificarea se face pe clona, nu aici.
- Owner-ul care isi depune cererea: o aproba MP-ul din pontaj, apoi pasul HR il face ALT om HR / owner (el nu poate). Daca singurul HR e
  chiar autorul, cererea asteapta un alt owner (trigger-ul o impune).
- `/co` (tokenul vechi): pentru cei 4 cu cont ERP, la fel ca la teren, dezactivarea per persoana e un DML separat, cu "da" (altfel pot depune
  pe doua cai).
- Pe calea ERP nu e poarta de 15 minute: cine are telefonul deblocat cu ERP-ul deschis poate depune in numele titularului (acelasi risc ca
  pentru orice ecran ERP).

## 7. Regulile L01-L25

- L01: RPC-urile (F1a, neschimbate): lock-ul persoanei / randul cererii INAINTE, identitatea + fisa reverificate DUPA (PG17 E1-E5).
- L02: n/a (nicio scriere noua in mai multi pasi; depunerea / anularea raman cate un RPC).
- L03: anularea = CAS pe versiune (F1a, neschimbat); n/a in rest.
- L04: idempotenta depunerii neschimbata (cheie + hash), testata si pe calea ERP.
- L05: ecranele F1b (registrul intentiei) neschimbate; disponibilitatea nu scrie nimic.
- L06: ordinea lock-urilor F1a neschimbata; identitatea citeste fara lock-uri si se reevalueaza dupa ultima asteptare (antetul migrarii).
- L07: identitatea impusa si in trigger-ul de stare (alta cale DEFINER testata), nu doar in RPC.
- L08: `auth.uid()` + rolul SQL real; niciun employee_id din parametri; niciun claim ca rol.
- L09: tinta = DOAR fisa proprie (izolarea k); HR / MP neschimbate.
- L10: n/a (fara secrete).
- L11-L13: n/a.
- L14: o tranzactie (runner), preflight + postconditii; revenirea testata aplicare -> revenire -> reaplicare (nu refuza cu date: decizia brief-ului).
- L15: poarta noua = F1c + exceptii exacte, amprente din generator, dependentele caii ERP amprentate, postconditia = poarta dinainte.
- L16: unicitatea profil / fisa = indicele real, verificat in preflight + poarta + in functie (count = 1).
- L17: eligibilitatea pe ziua Europe/Bucharest (`fn_portal_angajat_eligibil`, neschimbata).
- L18: butonul apare DOAR la `true` (eroare != false != necunoscut -> ascuns); SQL `IS NOT TRUE` / `IS NOT FALSE`.
- L19: o singura definitie a identitatii (`fn_portal_angajat_curent`), folosita de RPC-uri, trigger si disponibilitate.
- L20: caile legitime testate (ERP, teren, HR, MP, owner, alt HR), refuzurile si exceptiile.
- L21, L22: n/a.
- L23: listele (keyset F1a) neschimbate.
- L05 / L08 / L24 (Jakarinos r1 P1): portalul ERP e legat de contul cu care s-a deschis: clientul lui trimite DOAR tokenul acelui cont,
  verificat la expediere (si dupa orice asteptare); schimbarea contului inchide clientul si portalul; raspunsul intarziat al disponibilitatii
  se aplica doar daca contul si clientul sunt inca aceleasi; ecranul portalului primeste `key` = uid.
- L25: asteptarile din brief / spec; roluri reale (authenticated / teren / anon / service_role), postgres NOSUPERUSER; concurenta pe PG real
  cu doua sesiuni si control pozitiv.

## 8. Review Jakarinos

| Runda | Head | Verdict | Esential |
|---|---|---|---|
| r1 | 69e3a5f8 | NO-GO (0 / 1 / 1) | SQL-ul identitatii fara obiectii (Q1-Q4). P1: portalul ERP folosea clientul Supabase comun; o trimitere care astepta lacatul formularului putea pleca dupa schimbarea sesiunii pe alt cont. P2: revenirea suprascria fara sa verifice deriva. Q5: formularea "nu arunca niciodata" |
| r2 | 2927b0c8 | NO-GO (0 / 0 / 1) | P1 inchis (verificat si de el cu SDK-ul real). P2 partial: ACL-ul comparat doar pe beneficiari (WITH GRANT OPTION nedetectat). L25: bariera in testele cu asteptare |
| r3 | 3beb367d | **GO (0 / 0 / 0)** | P2 si L25 inchise; corectia /m (fail-closed fara ascultator) coerenta; amprentele recalculate independent = constantele |

Brief-urile si raspunsurile: `paw-data/brief/rocky_calea_erp_jak_r1..r3.md`, `paw-data/out/rocky_calea_erp_jak_r1..r3.log`.
Commitul de dupa GO schimba doar acest raport.
