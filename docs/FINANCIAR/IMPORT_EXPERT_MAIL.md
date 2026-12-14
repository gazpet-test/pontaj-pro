# Financiar — preluarea exporturilor WinMentor Expert din mail și recuperarea lunilor lipsă

Decizia owner-ului (06.12.2026), feliile 2 și 3 ale brief-ului: exporturile „Analiza descriptivă” pe care contabilitatea le trimite pe mail
(subiect „export WinMentor (Analiza Descriptivă) – <LUNA> <AN> VARIANTA <INTERMEDIARA|FINALA>”, atașament `.xlsx`) ajung singure în ERP ca importuri
**în așteptare**; un om cu `financiar.contab_activeaza` le verifică în ecran și le activează. **Nimic nu se activează automat.** Specificația fluxului:
`docs/FINANCIAR/IMPORT_EXPERT_SPEC.md` v5.1; migrările 20270301a / 1b / 1c; funcția edge `contab-expert-mail`; ecranul Financiar → Contabilitate → Importuri → „Din mail”.

## 1. Ce livrează

| Piesă | Unde | Ce face |
|---|---|---|
| Migrarea **20270301c** (1c) | `supabase/migrations/20270301c_financiar_contab_expert_1c_mail.sql` + revenirea | două funcții interne de CITIRE pentru edge (EXECUTE doar `service_role`, ale lui `postgres`): `contab_expert_intern_mail_context()` (poarta + contul de automatizare + dacă el poate propune) și `contab_expert_intern_mail_stari(text[])` (stările importurilor după id-ul mesajului). Nimic scris. |
| Edge **contab-expert-mail** | `supabase/functions/contab-expert-mail/index.ts` + `_shared/contabExpertMail.mjs` | `cauta` / `preia` (om cu `contab_propune`) și `cron` (jobul, cu `x-intern-secret`). Atașamentul trece prin ACELAȘI flux ca încărcarea manuală (`propuneCaActor` → `intern_creeaza` → parser → `intern_sigileaza` → import `propus`). |
| Ecranul „Din mail” | `src/ContabilitateWMTab.jsx` (`DinMail`) | lista mailurilor cu exportul de la o dată încolo (implicit august 2026) cu starea din ERP pe fiecare; butonul „Preia în așteptare”. Recuperarea istoricului = aceeași listă, lună cu lună, activarea de om. |
| Jobul cron | SQL pus de coordonator (§4) | o dată pe zi: mesajele din ultimele 10 zile fără import în ERP → preluate în numele contului de automatizare. |

## 2. Fluxul

1. **Cine pornește** (d): jobul pg_cron (postgres, antetul `x-intern-secret` = Vault `INTERN_EDGE_SECRET`, verificat în BD prin `fn_verifica_secret`) sau un om
   logat cu `financiar.contab_propune` (owner sau `user_module_access` pe cheia exactă, admin / editor), verificat în cod ȘI reverificat în SQL la fiecare
   funcție internă. `verify_jwt` rămâne pornit dar nu decide (cheia anon e un JWT valid). Apoi, pe TOATE căile, **poarta fluxului** (`contab_config_flux.flux_nou_activ`,
   prin `contab_expert_intern_mail_context`): închisă = 409 `FLUX_INACTIV`, nimic citit din Gmail, nimic urcat. Tokenul OAuth Google se obține leneș, la prima
   citire — adică după porți; un apel refuzat nu atinge Google.
2. **Căutarea**: Gmail API (același refresh token ca `redirect-mai-gov`), doar citire (`messages.list` / `get` / `attachments.get`), interogarea
   `subject:("export winmentor") has:attachment filename:xlsx` + `after:<începutul zilei, secunde Unix, București>` (ecran) sau, la cron, **zi cu zi**
   (`after:<zi> before:<zi+1>`, limitele în secunde Unix calculate în Europe/Bucharest — Gmail interpretează datele YYYY/MM/DD la miezul nopții PST — corecte și la
   trecerea orei de vară / iarnă; cele 11 zile ale ferestrei), **pagină cu pagină** (50 pe pagină; cursorul Gmail se întoarce ca `urmatoarea_pagina` + `partial: true`): ecranul are „Mai multe”; cronul
   citește fiecare zi COMPLET (toate paginile, cel mult 20 pe zi), deci mesajele deja importate ale unei zile aglomerate nu pot ascunde mesajele altei zile și nu e
   nevoie de stare persistată; o zi peste plafon (≥ 1.000 de mesaje cu exportul într-o zi) → `partial: true` + ziua în `zile_partiale`. Nimic nu se pierde tăcut peste limită.
   Mesajele care au deja un import (orice stare ≠ procesare) se raportează după stările din ERP, FĂRĂ să li se mai citească metadatele (durata rulării crește cu
   mesajele noi, nu cu cele vechi). Din fiecare mesaj nou se cer Google-ului DOAR metadatele (`fields=`: id, data, antetele, arborele MIME cu numele / id-ul / mărimea
   atașamentelor pe 4 niveluri + o santinelă pe nivelul 5) — corpul mailului (`body.data`) și `snippet` nu ajung în edge; un arbore mai adânc decât ce vedem =
   „structură MIME incompletă” (nepotrivit, încărcare manuală), nu „exact un atașament”; apoi octeții atașamentului ales.
3. **Descrierea mesajului** (conținut extern = date): subiectul e citit cu o **gramatică ancorată pe întregul subiect** (`subiectExport`): prefixe RE/FW/FWD,
   diacritice / majuscule / spații, liniuța dintre titlu și lună sunt toleranțele declarate; orice alt text (două perioade, două variante, „corecție …”, note) sau
   peste 300 de caractere = nerecunoscut (nu se alege „prima potrivire”); EXACT o parte cu nume `.xlsx` (se numără și cele inline, fără id de atașament; una singură
   inline = nepotrivit, încărcare manuală) ≤ 10 MB; corpul mailului nu e citit și nu e păstrat; din expeditor se reține doar domeniul. Altfel „nepotrivit”, cu motiv.
4. **Starea din ERP**: `contab_expert_intern_mail_stari([id-uri])` → pe fiecare mesaj, importurile cu acel `gmail_message_id` (orice stare, cu `cerere_id` și
   `propus_de`). Ecranul le arată. Cronul: import în `propus` / `activ` / `inlocuit` / `depasit` / `invalid` / `respins` → sărit (`exista`; reluarea unui invalid /
   respins e decizia unui om, din ecran, cu cerere nouă — altfel cronul ar reîncerca la nesfârșit același fișier); import în **`procesare` cu cererea PROPRIE a
   cronului** (`cerere_id` derivat + actorul automat) → **reluat** cu aceleași chei (BD-ul întoarce `existent`, loturile și sigilarea continuă); în `procesare` cu
   altă cerere (un om) → lăsat în pace (`in_lucru`).
5. **Preluarea**: `propuneCaActor` cu `luna` / `varianta` din subiect, `perioada_pana` (doar intermediar) = ziua trimiterii mailului (Europe/Bucharest),
   tăiată la luna exportului — **presupunere etichetată** (`perioada_dedusa: true`, afișată în ecran la import și la preluare); `gmail_message_id` pe import.
   Actorul: omul (JWT) sau contul de automatizare (`contab_config_flux.automat_profile_id`, citit din BD, L08). Cheile cronului sunt DERIVATE din id-ul mesajului
   (`cerere_id` și calea obiectului): o rulare întreruptă se reia identic (L04 / L05), un obiect deja urcat la aceeași cale e acceptat, nimic nu se șterge la refuz.
   Calea finală poartă și tipul din subiect (`uuidObiect(bază, tip)`, F1 după Jak r1): aceeași cerere cu alt tip / fără tip = altă cale = `CONFLICT_CERERE`.
   La om, `cerere_id` vine din ecran și stă în `localStorage` ca registru al intenției, PE UTILIZATOR (cheia conține id-ul contului) și cu citire–modificare–scriere
   serializată între file (Web Locks): o intrare pe mesaj, cu istoric — „în zbor” înaintea apelului, „creat” + `import_id` când un răspuns dovedește că importul
   există, „necunoscut” la rezultat nesigur; o cerere rămasă în zbor la remontare devine necunoscută. Un răspuns modifică intrarea DOAR dacă intrarea curentă e tot
   cererea trimisă (răspunsul întârziat al unei tentative vechi nu atinge una nouă pornită din altă filă). Cheia iese DOAR la o stare terminală dovedită (propus /
   existent sigilat / INVALID / refuz înaintea creării pe o intrare niciodată creată sau nesigură). Supraviețuiește schimbării filei și închiderii browserului;
   „Continuă preluarea” retrimite aceeași cerere (BD-ul reconciliază pe `cerere_id` + actor).
6. **Activarea**: numai în ecran, de un om cu `contab_activeaza`, cu `review_hash` (CAS) — neschimbată.

## 3. Fișa de securitate a–e (CLAUDE.md pct. 7)

- **(a) Conținut extern citit**: mailurile din căsuța owner-ului care trec filtrul Gmail; din ele DOAR subiectul (expresie strictă), id-ul, data, numele și
  octeții atașamentului `.xlsx` (parser strict, celulele = text / numere, niciodată interpretate). Corpul mailului nu e citit. Niciun text din mail nu ajunge
  în BD în afara subiectului rezumat (luna, varianta) și a numelui fișierului (≤ 300 caractere, afișat ca text).
- **(b) Ce scrie / face**: un obiect NOU în bucket-ul privat `contabilitate` (fără overwrite) + staging prin internele `intern_creeaza` / `adauga_sursa` /
  `sigileaza` / `invalideaza` (import `propus` sau `invalid`). NU activează, NU trimite mail, NU marchează / șterge nimic în Gmail, NU atinge bani sau drepturi.
- **(c) Identitate**: `service_role` în edge DOAR pentru storage, `fn_verifica_secret`, `contab_expert_intern_mail_*` (citire) și internele `intern_*`
  (EXECUTE exclusiv `service_role`, care REVERIFICĂ dreptul actorului în BD la fiecare apel). Actorul scris pe import: omul din JWT sau contul de automatizare
  din `contab_config_flux` (niciodată din cerere). `service_role` n-are DML pe niciun tabel `contab_*`. Motivul (spec §8 c): liniile, manifestul și sha-ul
  trebuie să vină DOAR de la parserul server-side.
- **(d) Cine pornește**: jobul cron (`postgres`, secretul din Vault) sau un om cu `contab_propune` — verificare de rol în cod (`esteApelIntern` /
  `poartaPropune`) și în SQL. Fără secret / cu secret greșit / fără drept = 401 / 403, nimic citit din Gmail.
- **(e) Confirmarea umană**: activarea (alt RPC, altă capabilitate, alt om). Regula tare (a)+(b): citește conținut extern ȘI scrie → poarta = cine pornește
  + ce poate scrie (doar staging, listă închisă) + omul la activare.

## 4. După merge — ce face coordonatorul (în ordine)

1. Migrările, prin runner: 1a → 1b (în fereastra cu deploy-ul edge-urilor + ecranului) → **1c** (cere 1b aplicată).
2. Deploy `contab-expert-propune`, `contab-expert-reia`, `contab-expert-fisier`, **`contab-expert-mail`** (verify_jwt = true). Secretele Gmail
   (`GMAIL_CLIENT_ID` / `GMAIL_CLIENT_SECRET` / `GMAIL_REFRESH_TOKEN`) există deja în Edge Secrets (redirect-mai-gov); nimic nou.
3. **Contul de automatizare** (decizia owner-ului, D4): un profil tehnic dedicat (nu un om), cu `user_module_access` pe `financiar.contab_propune` (editor) și
   NIMIC altceva (în special nu `contab_activeaza`); apoi, ca postgres: `UPDATE public.contab_config_flux SET automat_profile_id = '<uuid>', actualizat_la = now() WHERE id = 1;`
   (tabelul are doar trigger-e de refuz pe DELETE / TRUNCATE). Fără cont setat cronul răspunde `automat_neconfigurat` și nu face nimic.
4. Probă manuală: din ecran, „Caută în mail” → lista cu Aug–Nov → „Preia în așteptare” pe o lună → previzualizare → activare de om. Apoi `POST` pe edge cu
   `x-intern-secret` (ca jobul) → raport cu `exista` pe mesajele deja preluate.
5. **Jobul cron** (SQL, ca postgres; aceleași antete ca jobul `redari_fan_urmarire_zilnic`). pg_cron programează în UTC: `20 5 * * *` = **05:20 UTC = 08:20 București vara
   (EEST) / 07:20 iarna (EET)**; ora exactă nu contează pentru flux (mesajele din ultimele 10 zile se recuperează oricum). Dacă owner-ul vrea aceeași oră locală tot anul,
   programarea se schimbă la trecerea orei de vară / iarnă (două joburi sau ajustare manuală), nu e în această livrare:

```sql
SELECT cron.schedule('contab_expert_mail_zilnic', '20 5 * * *', $cmd$SELECT net.http_post(
    url := 'https://dxczwkbciseqniprspcu.supabase.co/functions/v1/contab-expert-mail',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'SUPABASE_ANON_JWT'),
      'apikey', (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'SUPABASE_ANON_JWT'),
      'x-intern-secret', (SELECT s.decrypted_secret FROM vault.decrypted_secrets s WHERE s.name = 'INTERN_EDGE_SECRET')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  )$cmd$);
```

6. **Registrul**: rând în `public.automatizari` (tip `cron_bd` + `edge_function`, referința `contab_expert_mail_zilnic` / `contab-expert-mail`,
   `secrete_nume` = `INTERN_EDGE_SECRET, SUPABASE_ANON_JWT (Vault); GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN, SUPABASE_SERVICE_ROLE_KEY (Edge Secrets)`,
   fișa a–e de la §3) + secțiunea din `claude_docs.registru_automatizari`.

**Oprirea**: `SELECT cron.alter_job((SELECT jobid FROM cron.job WHERE jobname = 'contab_expert_mail_zilnic'), active := false);` (sau `cron.unschedule`).
**Revenirea**: întâi jobul oprit și edge-ul oprit, apoi revenirea 1c (`supabase/revenire/20270301c_…_ROLLBACK.sql`), apoi 1b, apoi 1a (fiecare refuză dacă
următoarea e încă aplicată).

## 5. Ce rămâne declarat

- `perioada_pana` a unui intermediar din mail = ziua trimiterii mailului (subiectul nu o spune). Omul o vede în previzualizare; dacă nu e cea reală, încarcă
  manual cu ziua corectă (sau se cere contabilității să o pună în subiect — schimbare mică de expresie, versiune nouă de parser).
- Reminder-ul obligațiilor (spec §10: intermediar pe 20, final pe 15, notificări în platformă) NU e în această felie: tabelul `contab_expert_obligatii` și
  marcarea „satisfăcută” la activare există din 1a; cronul de reminder vine separat (PR4 din spec).
- D9 (tratamentul implicit, la Marilena) rămâne condiție de merge pentru întregul lanț.

## 6. Probe

- `npx vitest run src/contabExpertMail.test.js` (BD simulat STATEFUL: creeaza / sigileaza schimbă stările citite apoi): descrierea mesajului (gramatica
  ancorată: două perioade / text în plus / prea lung = nepotrivit; un singur xlsx; limite; imbricare), interogarea Gmail, cheile deterministe, perioada din ziua
  mailului; porțile prin `trateazaCerere` (secret greșit fără JWT 401, JWT anon 401, mod greșit 400, poarta fluxului închisă 409 pe toate căile — zero apeluri
  Gmail / storage); `cauta` (stările din ERP, paginarea cu 51 de mesaje + cursor, necunoscut = 503); `preia` (același flux ca manual; răspuns pierdut după creare
  → aceeași cerere continuă același import; nepotrivit 422; identitatea tehnică); `cron` (actorul din BD; dedup în orice stare; `in_lucru` al altcuiva lăsat în
  pace; rulare întreruptă → `reluat` cu aceleași chei la rularea următoare; paginare cu prima pagină deja importată; `partial` peste 10 pagini; obiect existent
  la cale deterministă fără ștergeri; calea aleatoare păstrează comportamentul vechi).
- `node scripts/pglite/test_contab_expert_local.mjs` secțiunea 7: 1c înaintea 1b = refuz; aplicare / reaplicare; revenirea 1b cu 1c = refuz; comportamentul
  funcțiilor ca rolurile reale (service_role da, authenticated 42501, JWT de om pe calea serverului = DREPT_LIPSA; dreptul contului de automatizare citit la
  fiecare apel); revenirea 1c = starea de după 1b EXACT; L15 v2; mutanți (drept în plus, funcție în plus, poarta închisă pe furiș, garda auth.uid() scoasă).
