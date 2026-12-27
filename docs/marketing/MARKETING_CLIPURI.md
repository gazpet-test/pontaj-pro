# Marketing: clipuri video și postări libere pe pagina de Facebook

Cererea: din modulul Marketing se pot publica pe pagina firmei (a) un clip video și (b) o postare care nu ține de un șantier
(ex. o felicitare de sărbători cu poză proprie și text). Livrarea are trei piese, în ordinea asta:

1. **Migrarea `20270315a_marketing_drepturi_media`** (revenire în `supabase/revenire/`): drepturile modulului în bază,
   coloanele și stările noi, bucket-ul privat `marketing-media`.
2. **Funcția `meta-publish`**: publicarea o singură dată, clipul, postarea liberă, verificarea fără retrimitere.
3. **Ecranul `src/Marketing.jsx`** (PR separat): „Postare nouă” → „Din șantier” sau „Liberă”. Merge și fără 1–2: postarea
   liberă apare „indisponibilă deocamdată”.

## Cine ce poate (decide baza, pe toate căile)

| Acțiune | Cine |
|---|---|
| vede postări, șantiere, lista de aprobatori, fișiere | owner, orice nivel pe modulul `marketing`, aprobatorii |
| creează / editează ciorne, încarcă fișiere | owner, nivel `editor` / `admin` pe `marketing` |
| aprobă, programează | (owner sau aprobator) **și** drept de editare; `aprobat_de` / `programat_de` le scrie baza (`auth.uid()`) |
| publică (buton) / „Verifică acum” | la fel ca aprobarea |
| publică programat (cron) | cron-ul, care reverifică ACUM aprobatorul și pe cine a programat (`fn_marketing_poate_aproba`) |
| stările `in_publicare` / `in_procesare` / `publicata`, `fb_*`, `publicat_*` | doar serverul (`meta-publish`, service_role) |
| „postabil” pe un șantier | doar owner-ul |
| anon | nimic |

Orice schimbare de conținut (text, poze, clip, durată, tip, șantier) pe o postare aprobată o trece înapoi în ciornă și
șterge aprobarea și programarea. O postare în publicare / la Facebook / publicată / anulată nu se mai schimbă din ecran.

## Postarea liberă

- `tip = 'libera'`, fără șantier, cu titlu intern scurt (≤ 120 de caractere, nu apare pe Facebook), fără rapoarte.
- Ori până la 10 poze JPG / PNG (≤ 15 MiB fiecare), ori **un** clip MP4 (H.264 + AAC, ≤ 200 MiB). MOV și alte formate
  se refuză în ecran cu mesaj clar („salvează clipul ca MP4”).
- Fișierele stau în `marketing-media` (privat), la `<id_postare>/<uuid>.<ext>`. Încărcare doar cât postarea e ciornă / eroare;
  nicio înlocuire, mutare sau ștergere din ecran. Baza verifică la atașare și la aprobare că fișierul există, că tipul
  din Storage se potrivește cu extensia și că mărimea e în plafon.
- Nu are nevoie de „postabil”, dar are nevoie de aprobare, ca orice postare.
- Textul propus de AI vine **doar** din indicațiile scrise de om (fără rapoarte, fără șantier, fără conținutul fișierelor).

**Limita globală Storage**: bucket-ul are 200 MiB / fișier, dar limita GLOBALĂ a proiectului (Dashboard → Storage →
Settings → „Upload file size limit”) trebuie să fie și ea ≥ 200 MiB, altfel clipurile mari sunt refuzate de serviciu.
Valoarea curentă nu a putut fi citită din sesiunea de cod: de verificat la aplicare.

## Publicarea o singură dată

1. Rezervare atomică: `aprobata → in_publicare` cu un id de încercare (`publicare_incercare`) și ora (`publicare_inceput_la`).
   Dublu-click, două taburi sau cron + buton: o singură cerere câștigă, celelalte primesc „se publică deja”.
2. Reverificări pe rândul rezervat: aprobatorul (și, la cron, cine a programat) are și acum drept de aprobare; text nevid;
   șantier postabil / fișierele postării libere în regulă. Orice refuz aici = `eroare` (nimic trimis).
3. Facebook:
   - **poze**: fiecare poză urcată nepublicată (`/{page}/photos`, `published=false`), apoi `/{page}/feed` cu `attached_media`;
   - **clip**: `POST /{page}/videos` cu `file_url` (adresă semnată, valabilă 3 ore) și `description` = textul, cu tokenul paginii.
4. Rezultatul:
   - succes la poze → `publicata` (id + link);
   - clip acceptat → `in_procesare` (id-ul clipului); „Verifică acum” sau cron-ul citesc `GET /{video-id}?fields=status,permalink_url`:
     gata → `publicata` cu linkul; eroare de prelucrare → `eroare`;
   - refuz **determinist** de la Facebook (HTTP 4xx + obiect de eroare cu `code` din lista albă: 10, 100, 102, 104, 190,
     200–299, 368, 506, fără `is_transient`) → `eroare` (se poate reaproba);
   - **orice alt răspuns** după ce cererea finală a plecat (timp depășit, rețea, 5xx, corp de necitit, eroare fără cod, cod
     tranzitoriu / necunoscut, limită de apeluri) → `de_verificat`: NU se retrimite. „Verifică acum” arată **candidații** de pe
     pagină (exact același text, apăruți în fereastra încercării: −2 min … +60 min), fiecare cu linkul și cu postarea din ERP de
     care e deja legat; nu leagă nimic singur. Omul deschide linkul și apasă „Da, asta e” (acțiunea `confirma`: candidatul se
     caută din nou pe server și nu poate fi deja legat de alt rând; confirmarea poartă id-ul încercării văzute de om, iar dacă
     între timp a pornit altă încercare = refuz) sau „Nu a apărut” (= `eroare`, apoi se poate aproba din nou). Căutarea citește
     paginile de pe Facebook până sub fereastră (fără tăiere); peste 20 de pagini spune omului că n-a putut citi tot.
   - o încercare rămasă `in_publicare` peste 15 minute (funcția oprită la jumătate) trece în `de_verificat` la verificare.
5. Fiecare scriere după rezervare e condiționată de id-ul încercării (o încercare veche nu poate suprascrie una nouă); rezervarea
   golește rezultatul unei încercări vechi (id-uri Facebook, link, statistici).
6. Baza are index unic pe `fb_post_id` și pe `fb_video_id`: o postare / un clip de pe pagină se leagă de cel mult un rând.
7. Cron-ul verifică întâi clipurile verificate cel mai demult (o verificare fără rezultat mută `updated_at`), deci niciun clip nu
   rămâne ignorat; o eroare de citire se raportează (nu „nimic de verificat”).
8. **Ceasul din bază (20270318a)**: `marketing_cron_tick()` (la 10 minute) cheamă `meta-publish {publica_programate}` când există
   o postare aprobată scadentă **sau** un clip `in_procesare` de urmărit **sau** o încercare `in_publicare` mai veche de 15 minute
   (și mai nouă de 25 de ore). Înainte pornea doar pentru postările aprobate scadente, așa că un clip rămânea „în prelucrare” până
   la primul „Verifică acum” (postarea 10, 26.12.2026: 2 ore). Funcția selectează exact aceleași rânduri (aceleași praguri, din
   `meta-publish/acces.ts`; testul de paritate le leagă).
9. **Clipul „în prelucrare” nu trece la om** (r2, Astra 6.3): când Facebook spune explicit că prelucrează clipul, avem codul lui
   (`fb_video_id`) și clipul va apărea; dacă l-am da omului, „Nu a apărut” + reaprobare l-ar trimite a doua oară (dublură). Așa că
   rămâne `in_procesare` până când Facebook spune gata (`publicata`) sau eroare (`eroare`), oricât ar dura; nu există plafon. Doar
   ritmul se schimbă: în prima zi se verifică la fiecare rulare (`CLIP_VERIFICARE_DEASA_MS`), apoi doar când ultima verificare
   (`updated_at`, mutat de funcție) e mai veche de 6 ore (`CLIP_VERIFICARE_RARA_MS`); ecranul spune „de peste o zi”. Un răspuns 200
   fără `video_status` (sau cu o valoare necunoscută) NU înseamnă „se prelucrează”: e o citire fără rezultat, nimic nu se schimbă.
   O stare de necitit se reîncearcă la rularea următoare. Rezultatul (gata / eroare) se scrie condiționat de aceeași încercare și
   același cod, din `in_procesare` sau din `de_verificat` (o trecere la om între citire și scriere nu pierde rezultatul); o eroare
   la scriere e spusă ca atare („nu a putut fi salvat”), nu ca modificare concurentă.
   **Încercările `in_publicare`** (funcția oprită la jumătate, rezultat necunoscut) sunt duse la om de funcție după 15 minute; ce
   rămâne peste 25 de ore (funcția stricată / lot mare: cel mult 20 pe rulare) **închide singur, local, ceasul din bază** (fără niciun
   apel la Facebook): `de_verificat` cu mesajul pentru om, oricâte ar fi. Închiderea merge rând cu rând, cu `FOR UPDATE SKIP LOCKED`:
   un rând ținut blocat de altă tranzacție e sărit (îl prinde rularea următoare), nu așteptat; dacă o regulă nouă refuză un rând,
   restul lotului ajunge tot la om, publicările programate merg mai departe, rândul refuzat apare în jurnalul bazei (avertisment cu
   id-ul, la fiecare rulare cât persistă), iar limita de 25 h din condiție îl ține în afara apelurilor. O eroare la citirea
   secretului sau la punerea cererii în coadă nu anulează închiderile făcute în aceeași rulare; fără nicio închidere, eroarea se vede
   ca azi (rularea pică).
10. **Codul cunoscut nu se înlocuiește**: pe o postare `de_verificat` care are deja codul primit de la Facebook la trimitere
   (`fb_video_id`), „Da, asta e” pe ALT clip e refuzat înainte de orice apel la Facebook (409), iar ecranul nu oferă „Nu a apărut”
   (lămurire în loc de buton). **Garda e și în bază** (20270318a, r5): trigger-ul `trg_marketing_postari_clip_cunoscut` (INVOKER,
   rulează înaintea regulilor 20270315a) refuză din client (`authenticated` / `anon`) trecerea `de_verificat → eroare` pe un rând
   care are deja `fb_video_id`, pe orice cale (ecran vechi, cerere directă la API): `MARKETING_CLIP_CUNOSCUT` (PT409; ecranul îl
   traduce), nimic scris, deci nici reaprobarea care ar retrimite clipul. Serverul (`meta-publish`, cu răspunsul lui Facebook) trece
   neatins; celelalte reguli 20270315a rămân cum sunt. „Verifică acum” citește clipul direct după cod, nu prin căutarea după text
   (descrierea poate fi schimbată pe Facebook): gata → `publicata` (cu linkul); eroare → `eroare` (se poate reaproba); „se
   prelucrează” → înapoi `in_procesare` (Facebook l-a confirmat; dacă nici această consemnare nu se poate scrie, răspunsul e eroare,
   nu „ok”); necitibil → rămâne `de_verificat`, cu motivul spus omului, **fără candidați** (r3, P2-02: alt clip nu poate fi legat
   oricum, iar „Nu a apărut” nu există pentru rândul cu cod; ecranul nu mai oferă butoane fără rost).
11. **Codul ales de om se păstrează** (r3, Jakarinos P1-04): la „Da, asta e” pe un clip (regăsit de server: același text, fereastra
   încercării, nelegat de alt rând), dacă Facebook răspunde fără `video_status` (stare necunoscută), codul se scrie pe rând
   (`fb_video_id` / `fb_post_id` / link), postarea rămâne `de_verificat` cu cod protejat (punctul 10: fără „Nu a apărut”, fără
   reaprobare, deci fără a doua trimitere), iar „Verifică acum” îi citește starea direct după cod (și după ce descrierea e schimbată pe
   pagină). Înainte, cererea pica (500) și codul se pierdea: clipul putea fi legat de alt id sau republicat. Scrierea legăturii e
   condiționată atomic de stare, încercare **și codurile citite la început** (`fb_video_id` / `fb_post_id`: nule sau aceleași): un cod
   apărut între timp (alt tab, ceasul) nu e suprascris (409 „s-a schimbat între timp”). Tot r3 (P2-01): clipul acceptat de Facebook (cod
   salvat) cu prima citire a stării fără rezultat nu mai e raportat ecranului ca `error` („Publicarea a eșuat”), ci ca avertisment.

## Facebook (Graph v22.0) — de confirmat în documentația Meta

Documentația Meta nu a putut fi deschisă din sesiunea de cod; punctele de mai jos sunt de confirmat la aplicare:

- publicarea clipului pe pagină: `POST /{page-id}/videos` cu `file_url` + `description` (opțional `title`), cu **tokenul paginii**;
  răspunsul are `id`; prelucrarea e asincronă (`status.video_status`: `processing` / `ready` / `error`);
- permisiuni: `pages_manage_posts` (plus `pages_read_engagement`, `pages_show_list`) și sarcina `CREATE_CONTENT` pe pagină;
- **verificarea fără să publici**: acțiunea `status` din `meta-publish` citește `me/accounts` (câmpul `tasks` al paginii) și
  `me/permissions` (doar citiri) și întoarce `poate_publica` + lista permisiunilor acordate;
- statisticile clipului: obiectul e clipul (fără `shares`), impresiile prin `/{video-id}/video_insights`
  (`total_video_impressions_unique`, `total_video_impressions`).

Testele folosesc doar un Facebook simulat (`supabase/functions/meta-publish/p1_clip_test.ts`); nicio cerere reală.

## Fișa de securitate

- **(a) conținut extern citit**: indicațiile scrise de colegi (trimise la AI pentru textul propus), răspunsurile Graph; fișierele
  încărcate de colegi NU sunt citite (nici de AI): doar trimise la Facebook prin adresă semnată.
- **(b) ce poate scrie / face**: rândurile `marketing_postari` (starea și câmpurile de publicare); publică pe pagina firmei;
  fără bani, fără drepturi, fără mailuri. Ceasul din bază (20270318a) scrie doar trecerea încercărilor `in_publicare` de peste 25 h
  în `de_verificat` + mesajul (nu atinge clipurile `in_procesare`; nu publică, nu retrimite, nu șterge). Trigger-ul
  `trg_marketing_postari_clip_cunoscut` (20270318a) nu scrie nimic: doar refuză o scriere a clientului (punctul 10).
- **(c) identitate**: `meta-publish` folosește service_role pentru scrierile de server (stările de publicare, pe care clientul nu
  le poate scrie); dreptul utilizatorului se decide înainte (JWT + aceleași reguli ca baza), iar la publicare baza reverifică
  aprobatorul.
- **(d) cine pornește**: butoanele (JWT; publicare / verificare = aprobator cu drept de editare; generare = editor); cron-ul cu
  secretul din Vault (doar publicarea programată + verificarea clipurilor / încercărilor rămase).
- **(e) confirmare umană**: aprobarea de către un aprobator e obligatorie înaintea oricărei publicări (și la postarea liberă);
  publicarea manuală cere confirmarea din ecran (text, numărul de poze sau clipul cu durata); `de_verificat` îl închide un om.

## Teste

- Baza: `supabase/tests/20270315a_marketing.test.sql` (drepturi pe conturi: fără modul, viewer, editor, aprobator viewer /
  editor, owner, anon; toate scrierile ecranului E1–E9; Storage; CHECK-uri), rulat local pe PGlite cu aplicare → test →
  revenire → reaplicare și mutanți (`supabase/tests/pglite/20270315a_marketing_local.mjs`); pe clonă:
  `supabase/tests/20270315a_marketing_clona.sh` (îl rulează coordonatoarea).
- Funcția: `supabase/functions/meta-publish/p1_*_test.ts` (reușită, refuz, timp depășit, 5xx, dublu-click, cron + buton,
  aprobator retras, clip, postare liberă, statistici, mutanți; 20270318a r2: clipul rămâne în prelucrare și după o zi, codul cunoscut
  nu se înlocuiește, selecția cron = ceasul, rezultatul scris din ambele stări, 200 fără stare ≠ „se prelucrează”, eroarea de scriere;
  r5: „se prelucrează” cu consemnarea refuzată = eroare spusă, iar postarea programată din fixtura t7 trece prin handlerul real până la
  `publicata`; r3 pe #1526: scenariul P1-04 cap-coadă — trimitere expirată, candidați, „Da, asta e” cu răspuns fără stare → cod păstrat,
  alt clip / „Publică” refuzate, recunoaștere după cod la „gata” —, codul apărut între timp nesuprascris, avertismentul P2-01, fără
  candidați la cod cunoscut necitibil, cu mutanții fiecărei apărări).
- Ceasul (20270318a): `supabase/tests/20270318a_marketing_cron_clipuri.test.js` (corp verbatim, amprente — și a funcției trigger —,
  paritatea pragurilor cu `acces.ts`, `index.ts` și ecranul, textele numărate de proba de clonă și de scriptul de concurență regăsite
  exact de atâtea ori în corpul nou, forma trigger-ului și traducerea codului în ecran), `supabase/tests/pglite/20270318a_marketing_cron_local.mjs`
  (peste stiva reală 20270315a — trigger, CHECK-uri; funcția de azi vs cea nouă pe aceeași matrice de cazuri, și cu închiderea
  refuzată; lotul de 201 clipuri + 30 de încercări cu ceasul simulat 48 h, funcția stricată / parțială: niciun clip la om, verificarea
  rară după prima zi; un rând refuzat în lot și coada care pică, tick cu tick, cu o postare programată pe care rezervarea o ia și
  scrierea finală o duce în `publicata`; garda codului cunoscut înainte / după migrare, ca aprobator cu JWT și ca server, cu revenire
  și mutanți ai trigger-ului / ai instalării; revenire, refuzuri, mutanți; `net.http_post` simulat), pe clonă
  `supabase/tests/20270318a_marketing_cron_clipuri_clona.sql` (NU cheamă funcția reală: copie temporară a corpului instalat, fără
  apel HTTP și fără secretul real, inclusiv un lot de 230 de încercări expirate, un rând refuzat, coada care pică și garda din bază cu
  un cont sintetic, totul anulat la final) și proba de concurență cu două sesiuni
  `supabase/tests/20270318a_marketing_cron_clipuri_concurenta.sh` (rând blocat de altă tranzacție → sărit, nu așteptat; mutantul fără
  `SKIP LOCKED` așteaptă și pică; schema de probă e proprie rulării, ștearsă doar de rularea care a creat-o și verificată că a dispărut);
  pe clonă le rulează coordonatoarea.

## Rămâne de probat cu un om de față (după aplicare)

- acțiunea `status`: `poate_publica` adevărat (sarcina + permisiunea);
- un clip scurt MP4 pe o postare liberă de test, publicat de un aprobator; clipul apare după prelucrare, linkul se salvează;
- o felicitare cu o poză; statisticile la ambele după câteva ore;
- limita globală Storage ≥ 200 MiB și încărcarea unui clip mare (cu reluare după întrerupere).
