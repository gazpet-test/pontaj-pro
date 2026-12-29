# Chat Web Gazpet: structura si drepturile (baza de date)

Migrarea `supabase/migrations/20270312a_chat_web_baza.sql` (NEAPLICATA pana la acordul owner-ului), revenirea in
`supabase/revenire/20270312a_chat_web_baza_ROLLBACK.sql`. Datele existente (chat-uri, membri, mesaje, poze) nu se ating.

## Tabele

| Tabel | Ce tine | Ce e nou |
|---|---|---|
| `internal_chats` | grupurile (nume, descriere, emoji, arhivat) | crearea directa doar owner-ul (ca azi: ecranul vechi pica deja la ceilalti); ceilalti prin `fn_chat_creeaza` |
| `chat_members` | cine e in grup, rolul (admin / member), citit pana la, sunet | garda `tg_chat_members_garda`; adaugarile si promovarile la admin din acelasi grup se fac pe rand |
| `chat_messages` | mesajele (text, poza, sters logic) | `client_id`, `reply_to_id`, drepturi pe coloane, garda `tg_chat_messages_garda` |
| `v_chat_list` | lista grupurilor mele cu necititele | neschimbata (security_invoker; necititele = mesajele altora, nesterse) |
| Storage `chat-imagini` | pozele, calea `<chat_id>/<nume>.<ext>` | doar membrii, 8 MiB, doar poze |

## Contractul cu ecranul

- **Trimitere fara dubluri**: ecranul pune un `client_id` (uuid) nou pe fiecare mesaj. Retrimiterea cu acelasi `client_id`
  da `23505` = mesajul e deja trimis (nu se mai trimite). Unicitatea e pe (expeditor, client_id).
- **Raspuns**: `reply_to_id` arata doar spre un mesaj din ACELASI chat (altfel `23503`). Daca mesajul citat e sters definitiv,
  raspunsul ramane, fara citat.
- **Paginare**: ultimele 50, cursor `(created_at, id)` descrescator; indexul `(chat_id, created_at DESC, id DESC)`.
- **Grup nou**: `fn_chat_creeaza(p_nume, p_descriere, p_emoji, p_membri uuid[]) -> id`. Atomic; creatorul devine admin.
  Nume 1-100 caractere, descriere pana la 500, emoji pana la 16 (gol = 💬), cel mult 200 de membri cu tot cu creatorul, toti
  cu cont activ. Erori: `42501` (fara cont / cont blocat), `PT400` (date invalide, nimic creat).
- **Citit**: `fn_chat_mark_read(chat_id)` nu muta citirea inapoi in timp; un nemembru primeste `42501`.
- **"Ocupat, incearca din nou" = `55P03`** (nimic schimbat): la adaugarea unui membru si la promovarea la admin, daca in acelasi grup
  se adauga / promoveaza cineva chiar atunci (`CHAT_MEMBRI_OCUPAT`); la `fn_chat_creeaza`, daca un cont din lista e chiar atunci in
  curs de stergere / modificare (nu asteapta mai mult de 200 ms). Plafonul de 3 admini (de azi) da `P0001`.
- **Inainte de migrare** ecranul trebuie sa mearga si fara coloanele / functia noua (lucrarea B).

## Cine ce poate

| Actiune | Membru | Admin grup | Owner ERP | Nemembru | Neautentificat |
|---|---|---|---|---|---|
| Citeste mesajele / membrii / pozele | da | da | da (tot, ca azi) | nu | nu |
| Scrie mesaj | da, in numele lui | da | doar in grupurile lui | nu | nu |
| Editeaza / sterge logic mesaj | doar ale lui | doar ale lui | orice (moderare) | nu | nu |
| Schimba autorul, chat-ul, data, cheia unui mesaj | nu | nu | nu | nu | nu |
| Adauga membri | nu | da (cont activ, max 200) | da (cont activ, max 200) | nu | nu |
| Schimba rolul unui membru | nu | da | da | nu | nu |
| Sunet / notificari | doar ale lui | doar ale lui | doar ale lui | - | - |
| Iese din grup | da | da / scoate pe altii | da | - | - |
| Urca poza | in grupurile lui | in grupurile lui | doar in grupurile lui | nu | nu |
| Sterge poza | doar pozele lui | doar pozele lui | doar pozele lui | nu | nu |

"Cont activ" = are profil in ERP, nu e sters si nu e blocat acum (`banned_until` in viitor, ca la inchiderea conturilor).
Calea server (functiile ERP, `service_role`) nu trece prin garzile clientului.

## Probe

- Test SQL (roluri reale, tranzactie anulata): `supabase/tests/20270312a_chat_web.test.sql`. Pe clona, ca postgres:
  `psql -X -v ON_ERROR_STOP=1 -c "SET clona.da = 'da'" -f supabase/tests/20270312a_chat_web.test.sql`.
- Proba locala (fara baza reala): `node supabase/tests/pglite/20270312a_chat_web_local.mjs` (aplicare + test, revenire, refuzuri, mutanti).
- Verificari statice: `npx vitest run supabase/tests/20270312a_chat_web_migrare.test.js`.
- Proba pe clona prin runner-ul real (aplicare, a doua aplicare refuzata, test, revenire = starea de dinainte, reaplicare, doua sesiuni
  simultane pe plafonul de 200, promovari, upsert si crearea fata de o stergere de cont, revenire finala; nu scrie nimic daca tinta nu
  e clona ceruta; sterge doar randurile rularii; starea comparata = `supabase/tests/20270312a_chat_web_stare.sql`; secventele pot
  ramane avansate):
  `CHAT312A_CLONA=da supabase/tests/20270312a_chat_web_clona.sh <dosar_jurnal> <system_identifier> [host] [port]`.
  Inainte de orice scriere verifica drepturile lui postgres cu care scrie si curata (`auth.users` SELECT / INSERT / DELETE etc.;
  lipsa = mesaj clar, iesire 1). Ultima linie a jurnalului poarta codul: `[iesire 0]` verde, `[iesire 1]` picat cu clona la loc,
  `[iesire 3]` clona NU e la loc; codul fiecarei rulari a runner-ului apare in jurnal (`[runner ... -> cod N]`).
- Functiile de azi ale chat-ului: definitiile EXACTE din productie (`pg_get_functiondef`, base64, cu spatiile de la final de rand) stau in
  `supabase/tests/fixtures/20270312a_chat_functii_exact.txt`. Scheletul de test le creeaza din ele, amprentele migrarii / revenirii vin din
  ele (testul static le compara), migrarea le cere identice octet cu octet, iar revenirea reface `fn_chat_mark_read` din ele si verifica
  toate cele 7, octet cu octet. Amprenta salvata de migrare cuprinde definitia completa a tuturor functiilor chat-ului, deci revenirea
  refuza (nimic schimbat) si o schimbare facuta dupa aplicare doar in antetul unei functii (ex. COST).
- Fara dosar de jurnal utilizabil, scriptul de clona scrie motivul doar la consola (stderr), tot cu `[iesire 1]`.
- Migrarea si revenirea refuza (nimic schimbat) daca RLS-ul nu e activ pe tabelele chat-ului si pe `storage.objects`.
- Dupa o revenire pe productie, runner-ul refuza aceeasi versiune: o reaplicare acolo cere o versiune noua (decizie separata).

## Riscuri ramase (stiute)

- Un mesaj scris cu cateva secunde inaintea unui "citit" care se salveaza mai tarziu poate sa nu apara ca necitit.
- `fn_chat_creeaza` nu are cheie anti-dublura: un dublu click poate crea doua grupuri (ecranul blocheaza butonul).
- Fara limita de ritm la crearea grupurilor; textul mesajelor sterse logic ramane citibil pentru membri prin API.
- Linkurile semnate deja emise pentru poze raman valabile pana expira (1 ora).

## Documente la agrafa (migrarea 20270314a, NEAPLICATA)

Cererea: la agrafa, pe langa poza, documente (PDF, Word, Excel etc.). v1 = un document pe mesaj; pozele raman neatinse.

- **Alegerea: tabel separat `public.chat_documente`** (nu coloane noi pe `chat_messages`): `chat_messages` si functiile `fn_chat_*`
  raman exact ca dupa 20270312a, deci 20270314a nu schimba amprenta pe care o cere 20270313a (notificarile) si cele doua se pot
  aplica in orice ordine. Randul: `chat_id`, `mesaj_id` (unic), `cale` (unica), `nume` (curatat, 1..200), `extensie`, `mime`, `marime`.
- **Bucket privat `chat-documente`**, maxim 25 MB, lista POZITIVA: pdf, doc, docx, xls, xlsx, ppt, pptx, odt, ods, csv, txt, dwg, dxf,
  zip (tipul MIME e cel canonic al extensiei, `fn_chatdoc_mime`). Nu: html, svg, js, exe, docm / xlsm etc. Calea: `<chat_id>/<uuid>.<ext>`.
- **Numele**: text simplu, fara cai (se pastreaza ce e dupa ultimul `/` sau `\`), fara caractere de control sau de directie (bidi),
  fara `<>:"|?*`, spatii comasate, maxim 200; extensia numelui = extensia fisierului. Cazurile comune JS / SQL: `src/chat/chatDocumente.cazuri.js`.

### Contractul cu ecranul

1. Incarcarea: fisierul brut, cu `Content-Type` = tipul canonic al extensiei, in `chat-documente/<chat_id>/<uuid>.<ext>` (doar membrii
   chat-ului pot incarca; fisierul e al celui care il incarca).
2. Trimiterea: `rpc('fn_chatdoc_trimite', { p_chat_id, p_cale, p_nume, p_client_id, p_reply_to_id })` -> id-ul mesajului. Serverul verifica
   ca fisierul exista, e incarcat de autor in acel chat, are marimea si tipul permise; scrie mesajul (`📎 nume`, apare asa in lista de
   chat-uri, notificari si clientii vechi) si randul documentului in aceeasi tranzactie.
   Reluarea cu aceeasi cheie `client_id` si aceeasi cerere (chat, fisier, numele curatat, citatul) intoarce acelasi mesaj (idempotent);
   aceeasi cheie cu alta cerere = 23505. Amprenta cererii sta pe randul documentului (`cerere_md5`).
   Doua trimiteri ale aceluiasi fisier se asteapta una pe alta (lacat pe cale): a doua primeste acelasi mesaj sau 23505.
   Clientii NU sterg fisiere din bucket (nici cele netrimise): odata incarcat, un fisier nu poate disparea de sub un mesaj. Serviciul
   Storage verifica dreptul de stergere separat de stergerea efectiva, deci o regula de stergere „doar daca nu e trimis” nu s-ar putea
   tine sigur; „Anuleaza” pe ecran doar opreste trimiterea, fisierul incarcat ramane (necitibil pentru ceilalti).
   La trimitere serverul pastreaza amprenta metadatelor fisierului (`obiect_md5`); fisierul se citeste doar cat are EXACT acele
   metadate. Daca e inlocuit dupa trimitere (pe orice cale a serviciului, inclusiv una care scrie ca administrator), devine
   necitibil: mesajul nu poate arata alt continut decat cel verificat.
3. Citirea: `chat_documente` filtrat pe `mesaj_id`; descarcarea = link semnat scurt, cerut la apasare.

Erori: `42501 CHAT_ACCES_REFUZAT` (nu e membru / fisierul nu e al lui), `PT400 CHAT_DOC_*` (cale, tip, nume, marime invalide;
`CHAT_DOC_PREA_MARE`), `PT409 CHAT_DOC_NEINCARCAT` (fisierul nu e in bucket), `23505 CHAT_CHEIE_REFOLOSITA` (aceeasi cheie pe alt fisier)
sau `CHAT_DOC_DEJA_TRIMIS` (fisierul e deja intr-un mesaj). Fara functie / tabel (migrarea neaplicata) ecranul arata
„Document: indisponibil deocamdata”.

### Cine ce poate (documente)

| Actiune | Cine |
|---|---|
| Incarcare fisier | membru curent al chat-ului |
| Trimitere mesaj cu document | autorul fisierului, membru curent (prin `fn_chatdoc_trimite`; tabelul nu are drept de scriere pentru clienti) |
| Citire rand / fisier trimis | membrii curenti + owner-ul aplicatiei (ca la poze); mesaj sters sau fisier inlocuit dupa trimitere = fisier inaccesibil |
| Citire fisier netrimis | doar cel care l-a incarcat, cat e membru |
| Stergere fisier | niciun client (nici autorul); curatarea = calea server, decizie separata |
| Modificare fisier | nimeni |

### Probe

- Test SQL (roluri reale, tranzactie anulata, peste 80 de verificari): `supabase/tests/20270314a_chat_documente.test.sql`, pe clona cu
  `SET clona.da = 'da'`.
- Proba locala (PGlite): `node supabase/tests/pglite/20270314a_chat_documente_local.mjs` (aplicare + test + amprenta 312a neschimbata,
  revenire / refuzuri / reaplicare, mutanti, paritate JS / SQL).
- Statice: `npx vitest run supabase/tests/20270314a_chat_documente_migrare.test.js`.
- Clona prin runner (CRLF nu conteaza, iesirea psql e curatata de CR): `CHATDOC_CLONA=da supabase/tests/20270314a_chat_documente_clona.sh
  <dosar_jurnal> <system_identifier> [host] [port]` (aplicare, test, a doua aplicare = 11, revenire = starea de pornire, reaplicare,
  doua sesiuni simultane: aceeasi cheie, acelasi fisier cu alta cheie; autorul nu poate sterge fisiere; curatare). Starea: `supabase/tests/20270314a_chat_documente_stare.sql`.

### Ordinea

20270312a aplicata -> 20270313a si 20270314a in orice ordine. Revenirea 20270314a refuza daca exista documente trimise sau fisiere in
bucket (decizie separata de curatare) si se face inaintea revenirii 20270312a.

### Riscuri ramase (documente)

- Fisierele mesajelor sterse si cele incarcate dar netrimise (anulate, refuzate) raman in bucket, necitibile pentru ceilalti; curatarea
  lor (job pe server, ex. netrimise mai vechi de o zi) e o decizie separata. Pana atunci ocupa spatiu, si revenirea migrarii refuza cat
  exista fisiere in bucket.
- Linkurile semnate deja emise raman valabile pana expira. Ecranul cere linkuri de 2 minute, la apasare, dar durata o alege cel care
  cere linkul: un membru isi poate cere singur, direct, un link mai lung cat fisierul e neschimbat. Daca autorul inlocuieste apoi
  fisierul (link semnat de incarcare cu suprascriere), linkul acela serveste continutul nou pana expira. Linkurile cerute dupa inlocuire
  sunt refuzate. Inchiderea completa = descarcare printr-o functie pe server cu durata impusa (deploy, decizie separata).
- Amprenta obiectului compara reprezentarea serializata a metadatelor (`metadata::text`), nu egalitatea jsonb: o rescriere a
  metadatelor fara reincarcare (ex. `1` scris ca `1.0`) ar face documentul inaccesibil (fals pozitiv de disponibilitate, nu alt
  continut). Serviciul de fisiere nu rescrie metadatele la citire; proba pe versiunea instalata o face coordonatoarea pe clona.
- Owner-ul aplicatiei poate citi documentele (ca la poze).
- Tipul se verifica dupa EXTENSIE si dupa tipul declarat la incarcare, nu dupa continut: baza de date nu poate citi continutul
  fisierului. Un fisier cu macro-uri redenumit (ex. .docm -> .docx) sau un .doc / .xls vechi cu macro-uri, ori o arhiva .zip cu orice in ea,
  trec. Atenuari: descarcarea e mereu ca fisier (cu numele original), Office blocheaza implicit macro-urile din fisierele descarcate si
  refuza un .docx care are de fapt macro-uri. O verificare de continut pe server (functie separata, cu fisierul tinut „in carantina”
  pana trece) e o decizie separata (cere deploy).
- O incarcare intrerupta se reia de la zero (fara incarcare pe bucati in v1).

## Etapa 3: conversatii in doi, audio, mentiuni (migrarea 20270327a, NEAPLICATA)

Cere 20270312a, 20270313a si 20270314a aplicate, exact in forma lor (amprentele salvate de ele in comentarii). Ecranul se face in alt PR;
pana la aplicare functiile lipsesc (`PGRST202` / `42883`) si ecranul arata „indisponibil deocamdata”, ca la documente.

### Conversatii in doi (direct)

- Un chat cu `chat_type = 'direct'`, exact 2 membri, amandoi `member`; perechea sta in `public.chat_directe` (`user_mic < user_mare`, cheie
  primara pe pereche, `chat_id` unic) -> o singura conversatie pe pereche, oricine o deschide. Tabelul nu are niciun drept pentru clienti.
- Numele chat-ului e neutru (`Conversație în doi`, coloana e NOT NULL); **ecranul arata numele celuilalt**, din `fn_chat_directe_mele`.
- Nimeni (niciun client, nici owner-ul) nu adauga / scoate membri, nu schimba roluri, nu redenumeste, nu arhiveaza, nu sterge si nu transforma
  un chat in doi in grup sau invers (`chat_type` nu se mai schimba pe nicio cale). Fiecare membru isi schimba doar randul lui: citit
  (`fn_chat_mark_read`), „fara sunet”, notificari. Caile server (stergerea unui cont, RPC-urile) trec.
- **Confidentialitate**: exceptia owner-ului ERP (`fn_is_app_owner`) NU mai acopera conversatiile in doi: nici mesaje, membri, chat, poze,
  documente, nici lista (`v_chat_list`), nici necititele. Pe grupuri ramane ca azi. Regula sta intr-un singur loc: `fn_chat_owner_peste(chat, user)`
  (owner SI chat-ul nu e in doi), folosita de toate cele 11 politici care o aveau si de `fn_chat_imagine_permis` / `fn_chatdoc_permis` (Storage).
- **Cine afla membrii (r2)**: `fn_is_chat_member(chat, user)` / `fn_is_chat_admin(chat, user)` sunt apelabile de clienti. Pe o conversatie in
  doi, un client care NU e membru al ei (orice cont, inclusiv owner-ul ERP; anon; fara sesiune) primeste `false`, exact ca pentru un id de chat
  inexistent. Raspund adevarul: membrii conversatiei, intrebarea despre tine insuti si caile server (rolul instructiunii nu e `anon` /
  `authenticated`: postgres, cron, functiile edge cu `service_role`). Pe grupuri: neschimbat. Regula intr-un singur loc: `fn_chat_membri_vizibili`.
  Politicile, trigger-ele si RPC-urile intreaba mereu despre apelantul insusi, deci nu se schimba nimic pentru ele.
- **Owner-ul ERP poate avea propriile conversatii in doi**, ca orice cont (le deschide, le citeste, scrie, vede membrii); nimeni din afara celor
  doi, nici owner-ul, nu are acces la conversatiile ALTORA. Testul SQL verifica explicit ambele sensuri.
- **Cont dezactivat**: conversatia ramane citibila pentru amandoi; un mesaj nou (text, poza, document, vocal) e refuzat cu
  `PT409 CHAT_DIRECT_CONT_INACTIV` pe ORICE cale (trigger pe `chat_messages`), iar `poate_scrie = false` in lista. Daca contul e sters de tot,
  randul perechii dispare (cascada): celalalt citeste in continuare conversatia din lista de chat-uri, dar ea nu mai apare in `fn_chat_directe_mele`.

### Audio (prin documente)

- Aceeasi cale ca documentele (bucket `chat-documente`, 25 MB, lista POZITIVA). Extensii noi si tipul canonic (exact acest `Content-Type` la incarcare):

| Extensie | Tip |
|---|---|
| m4a | audio/mp4 |
| mp3 | audio/mpeg |
| aac | audio/aac |
| ogg, opus | audio/ogg |
| wav | audio/wav |
| webm | audio/webm |
| amr | audio/amr |

- Inregistrarea din browser (MediaRecorder) da tipuri cu parametri (`audio/webm;codecs=opus`, `audio/ogg;codecs=opus`, `audio/mp4`): ecranul
  ia partea dinainte de `;`, alege extensia (webm / ogg / m4a) si incarca cu tipul CANONIC din tabel, FARA `codecs=`. Serverul refuza orice alt
  tip declarat (`PT400 CHAT_DOC_TIP_NEPERMIS`). Cazurile comune: `supabase/tests/fixtures/20270327a_chat_audio_tipuri.json` (cheia `inregistrare`).
- Un fisier audio trimis ca fisier = `fn_chatdoc_trimite` (neschimbata, aceleasi argumente si rezultat).
- Mesajul vocal are marcajul lui (`chat_documente.vocal = true`) si durata in secunde (`durata_s`, 1..300). **Durata e informativa**: o declara
  ecranul, serverul verifica doar forma (intreg 1..300) si ca fisierul e audio, nu citeste fisierul.
- Textul mesajului vocal incepe cu prefixul `🎤 Mesaj vocal (m:ss)`. **Un ecran neactualizat (versiunea de dinainte de etapa 3) arata doar
  acest text** (si documentul atasat ca fisier obisnuit), fara player; dupa actualizarea ecranului, mesajul apare ca mesaj vocal.

### Contractul cu ecranul (etapa 3)

| RPC | Argumente | Rezultat | Erori |
|---|---|---|---|
| `fn_chat_direct_deschide` | `{ p_user }` (uuid-ul celuilalt) | id-ul chat-ului (bigint); existent sau nou | `42501 CHAT_ACCES_REFUZAT` (fara sesiune / contul tau inactiv), `PT400 CHAT_DIRECT_INVALID` (lipsa sau tu insuti), `PT409 CHAT_DIRECT_CONT_INACTIV` (celalalt nu e activ si conversatia nu exista inca), `55P03` (ocupat, reincearca) |
| `fn_chat_directe_mele` | — | randuri `{ chat_id, celalalt, nume, poate_scrie }` | `42501 CHAT_ACCES_REFUZAT` (fara sesiune) |
| `fn_chatdoc_trimite_vocal` | `{ p_chat_id, p_cale, p_durata_s, p_client_id, p_reply_to_id }` (ultimul optional) | id-ul mesajului | ca `fn_chatdoc_trimite` + `PT400 CHAT_DOC_DURATA_INVALIDA` (lipsa / in afara 1..300); `PT400 CHAT_DOC_TIP_NEPERMIS` daca fisierul nu e audio |

- `fn_chat_direct_deschide`: idempotenta si fara curse (lacat pe pereche): doua deschideri simultane, de la oricare dintre cei doi, dau acelasi id.
  Conversatia existenta se deschide si cand celalalt cont e inactiv (de citit).
- (r3) Crearea efectiva (chat, cei doi membri, perechea) e in functia INTERNA `fn_chat_direct_creeaza(p_mic, p_mare)`: nu o poate chema niciun
  client si nici `service_role` (o cheama doar `fn_chat_direct_deschide`, dupa lacatul perechii si cautare). Asteptarea de cel mult 200 ms pe
  lacatele de cheie e clauza ei (`SET lock_timeout = '200ms'`, ca `fn_chat_creeaza`), deci functia publica nu mai contine `set_config`
  (controlul 0e al runner-ului, `scripts/control_0e.sql`, o refuza la o functie executabila de clienti). Functia interna nu se bazeaza pe
  apelant: reverifica identitatea (`auth.uid()`), perechea ordonata (doua conturi diferite), ca apelantul e unul dintre cei doi, conturile
  active, ca lacatul perechii e tinut de tranzactie si ca perechea nu exista. Pentru ecran nu se schimba nimic (acelasi RPC, aceleasi erori).
- `fn_chatdoc_trimite_vocal`: numele documentului il pune serverul (`Mesaj vocal.<ext>`); textul mesajului = `🎤 Mesaj vocal (m:ss)` (asa apare
  in lista, in notificari si la clientii vechi). Reluarea cu aceeasi cheie si aceeasi cerere (inclusiv durata) = acelasi mesaj; alta durata
  cu aceeasi cheie = `23505 CHAT_CHEIE_REFOLOSITA`.
- Scrierea intr-o conversatie in doi cu un cont inactiv (orice RPC de mesaj sau insert direct): `PT409 CHAT_DIRECT_CONT_INACTIV` ->
  ecranul arata „Colegul nu mai are cont activ; conversatia ramane de citit”. Doar pentru cei doi membri: un nemembru primeste refuzul
  obisnuit al politicii (`42501`), ca la orice chat in care nu e (r2).
- Garzile (erori pe care ecranul nu ar trebui sa le vada, doar daca incearca o cale interzisa): `CHAT_DIRECT_DOAR_PRIN_FN_CHAT_DIRECT_DESCHIDE`,
  `CHAT_DIRECT_NEMODIFICABIL`, `CHAT_DIRECT_MEMBRI_FICSI`, `CHAT_TIP_IMUABIL` (toate `42501`). Redenumirea / arhivarea / scoaterea altuia
  printr-un update direct pe tabel nu da eroare: politicile filtreaza randul (0 randuri schimbate).
- Mentiunile raman scrise in text ca azi (`@Prenume Nume`, `src/chat/chatMentiuni.js`); serverul le citeste singur pentru notificari, ecranul
  nu trimite nimic in plus. Notificarea primita are `me: true` cand destinatarul e mentionat (vezi `CHAT_PUSH.md`).

### Mentiunile pe server = acelasi contract ca ecranul

- `fn_chat_mentionati(chat, text)` = membrii chat-ului mentionati in text, cu ACELASI algoritm ca `src/chat/chatMentiuni.js` (`fn_chat_mentionati_lista`
  e portul lui). Vectorii comuni (ecran si server): `supabase/tests/fixtures/20270327a_chat_mentiuni_vectori.json` (cratime, spatii duble,
  diacritice, mail de tip `a@b`, sfarsit de propozitie, nume duplicate, NBSP), rulati de testul static (JS) si de proba PGlite / clona (SQL).
- **Divergente declarate** (marcate `divergent` in vectori, cu asteptari separate js / sql): litera `İ` (I cu punct, U+0130) si sigma finala `ς`.
  JS face literele mici cu corespondenta completa Unicode, Postgres (`pg_c_utf8`) cu cea simpla. Nume romanesti: fara diferenta.
- „Caracter de cuvant” = multimea calculata cu Node (Unicode 17.0); un Node cu alta versiune Unicode poate diferi pe litere adaugate recent
  (testul static spune daca versiunea s-a schimbat).

### Cine ce poate (etapa 3)

| Actiune | Cine |
|---|---|
| Deschide o conversatie in doi | orice cont activ, cu alt cont activ (sau una existenta, cu oricine) |
| Citeste conversatia in doi (mesaje, poze, documente, membri) | doar cei doi membri; owner-ul ERP NU (decat in conversatiile lui) |
| Afla membrii prin `fn_is_chat_member` / `fn_is_chat_admin` | in doi: cei doi membri si caile server; altfel `false`, ca la un chat inexistent |
| Scrie in ea | cei doi, cat AMBELE conturi sunt active |
| Membri / nume / arhivare / stergere / tip | nimeni (doar caile server) |
| Citit, „fara sunet”, notificari | fiecare membru, pe randul lui |
| Grupuri | neschimbat (owner-ul ERP vede si administreaza ca azi) |

### Caile verificate

- Politicile celor 4 tabele (11 politici cu exceptia owner-ului, rescrise prin `fn_chat_owner_peste`), Storage (poze + documente), `v_chat_list`
  (security_invoker, leaga doar membrii proprii), `fn_chat_total_unread` / `fn_chat_push_necitite` (doar chat-urile in care esti membru),
  Realtime (`postgres_changes` aplica politicile SELECT), RPC-urile existente (`fn_chat_creeaza`, `fn_chat_mark_read`, `fn_chatdoc_trimite` lucreaza ca
  membru, nu ca owner). Asistentul ERP si functiile edge nu citesc tabelele chat-ului (cautare in `supabase/functions`, `src`, `api`, `scripts`).

### Probe

- Test SQL (roluri reale prin `SET ROLE`: membru, nemembru, owner nemembru, anon, service_role, cont inactiv; peste 200 de verificari, tranzactie
  anulata): `supabase/tests/20270327a_chat_direct_audio_mentiuni.test.sql`, cu `SET clona.da = 'da'` si vectorii in `clona.vectori_mentiuni`.
- Proba locala (PGlite): `node supabase/tests/pglite/20270327a_chat_direct_audio_mentiuni_local.mjs` (aplicare + test + testele 12a / 13a / 14a
  dupa 27a, revenire = starea de dinainte, refuzuri, reaplicare, revenirea in lant, mutanti, paritatea vectorilor, masuratoare pe grup de 30;
  r2: t6 = acelasi lucru pe o baza cu colatia ICU en-US, unde forma r1 e refuzata; t7 = plafonul tranzactiei la aplicare si la revenire;
  r3: controlul 0e = fisierul runner-ului `scripts/control_0e.sql` rulat dupa aplicare, pe colatia C si pe ICU: 0 randuri; forma r2
  (`set_config` in functia publica) e prinsa ca mutant, de 0e si de testul SQL, sectiunea Z, care contine aceeasi interogare, verificata
  octet cu octet de testul static).
- Statice: `npx vitest run supabase/tests/20270327a_chat_direct_audio_mentiuni_migrare.test.js`.
- Clona prin runner: `CHAT327A_CLONA=da supabase/tests/20270327a_chat_direct_audio_mentiuni_clona.sh <dosar_jurnal> <system_identifier> [host] [port]`
  (aplicare, test, a doua aplicare refuzata, revenire = starea de pornire, reaplicare, doua deschideri simultane din doua sesiuni = acelasi chat,
  curatare). Starea: `supabase/tests/20270327a_chat_direct_audio_mentiuni_stare.sql`.
- Dupa 27a, testul 20270314a pica DOAR la verificarea „bucket-ul: 14 tipuri” (are 21); asteptat si declarat in proba locala.

### Aplicare si revenire (comenzile exacte, r2)

Doar prin runner, cu plafonul tranzactiei de **15000 ms** (migrarea si revenirea il cer EXACT: fara el, sau cu alta valoare, validatorul
runner-ului refuza inainte de conexiune, iar garda din fisier refuza in tranzactie; peste 15 s = tranzactia oprita, nimic aplicat):

```
bash scripts/livrare_migrare.sh --migrare supabase/migrations/20270327a_chat_direct_audio_mentiuni.sql --sha256 <sha256 fisier> \
  --versiune 20270327100000 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres \
  --plafon-tranzactie-ms 15000

bash scripts/livrare_migrare.sh --migrare supabase/revenire/20270327a_chat_direct_audio_mentiuni_ROLLBACK.sql --sha256 <sha256 fisier> \
  --versiune 20270327100001 --tinta-db postgres --tinta-sistem <system_identifier> --tinta-host <H> --tinta-port <P> --user postgres \
  --plafon-tranzactie-ms 15000
```

- **De ce 15000** (nu 5000): ritualul portilor Izometrie (verificarea „inainte” + POST, ~2,6 s pe apel pe productie, ca la 20270308a /
  20270311a) + pasul „dupa” al runner-ului + cele 5 stampile nu incap in 5 s. Fara amprenta globala (valoarea e intre 100 si 600000).
- **Cat sta chat-ul blocat**: verificarile care nu cer lacatul (garda, plafonul, portile „inainte”) se fac INAINTEA lui `LOCK TABLE`; sub lacat
  raman amprentele, schimbarile si POST-ul (poarta reala). Migrarea scrie la final `NOTICE LOCK_CHAT_MS <n>` (r3: ms de la CEREREA lacatului,
  inainte de `LOCK TABLE`, deci cu asteptarea lui, pana la sfarsitul POST-ului): pe clona se citeste din jurnal; estimat 5-8 s pe productie.
  **Nu e durata completa**: dupa el urmeaza garda portilor din runner si inregistrarea; durata completa a tranzactiei = `NOTICE LIVRARE_TIMP`
  al runner-ului. Revenirea: lacatele `NOWAIT` (ocupat = refuz imediat, se reia).
- Proba pe clona (`..._clona.sh`) da aceleasi argumente runner-ului.

### Ordinea

12a -> 13a si 14a (orice ordine) -> 27a. Revenirile in ordine inversa: 27a INAINTE de 14a / 13a / 12a (acelea refuza cat 27a e aplicata, fiindca
amprentele lor nu se mai potrivesc). Revenirea 27a pune inapoi EXACT forma lasata de 12a + 13a + 14a (definitiile salvate in comentariul
`chat_directe`, verificate cu amprentele de dinainte), deci revenirile vechi gasesc iar amprentele exacte. Revenirea 27a refuza daca exista
conversatii in doi, documente audio sau fisiere audio in bucket (decizie separata de curatare).

### Riscuri ramase (etapa 3)

- Migrarea tine `ACCESS EXCLUSIVE` pe `chat_messages`, `chat_members`, `internal_chats`, `chat_documente` cat ruleaza (DDL scurt, tabele mici,
  `lock_timeout` 2 s: ocupat = nimic schimbat, se reia). Revenirea ia lacatele `NOWAIT`.
- Un apelant care deschide in `REPEATABLE READ` (nu e cazul PostgREST) poate primi `23505` la o deschidere simultana (atomic, nimic pe jumatate).
- `fn_chat_e_direct(chat)` si `fn_chat_owner_peste(chat, user)` sunt apelabile de clienti (le folosesc politicile si trigger-ele): spun doar
  daca un id de chat e „in doi”, nimic despre membri sau continut. La fel refuzul `CHAT_DIRECT_MEMBRI_FICSI` (incercarea de a te adauga).
- Forma comparata de PRE / POST (`pg_temp.chat_et3_forma`) are colatia C fixa pe fiecare cheie de ordonare (r2): rezultatul nu depinde de
  colatia bazei (productia si clona: ICU en-US). Proba locala o verifica pe o baza PGlite cu ICU en-US (t6); colatia exacta a productiei
  (versiunea ICU) se vede abia pe clona.
- PRE cere ca `fn_is_chat_member` / `fn_is_chat_admin` sa aiba forma lasata de 12a (proprietar postgres); altfel refuza, nimic schimbat.
- Durata mesajului vocal e cea declarata de ecran (informativa).
- Tipurile MediaRecorder difera pe browsere (Safari: `audio/mp4`); proba reala a incarcarii pe telefon se face cu ecranul.
