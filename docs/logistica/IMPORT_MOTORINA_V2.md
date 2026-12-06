# Import motorină v2 — arhivele WhatsApp ale grupurilor de raportare + tranzacțiile Rompetrol: modelul țintă și feliile reparării

Data: 06.12.2026 (r3, după review-urile de proiectare Jakarinos r1 și r2) · Stare: **specificație (doar document)**; decizia owner-ului din 06.12.2026: (A) această
specificație, (B) OCR-ul orfanilor devine doar propunere (PR #1290, felia F0 de mai jos). Baza: auditul read-only Jakarinos din 06.12.2026 pe fluxul de azi
(7 constatări P1 + P2/P3) și decizia owner-ului că asistentul firmei (un cont WhatsApp al firmei, membru în grupurile de raportare a motorinei) va produce zilnic
arhiva, în formatul exportului WhatsApp. Nimic de aici nu e aplicat; fiecare felie are PR-ul ei, review Jakarinos și „da”-ul owner-ului la migrări.

Repo-ul e public: documentul nu conține nume de persoane, numere de înmatriculare reale sau prețuri; exemplele folosesc `XX 00 AAA`, `UT123`, „șoferul A”.

## 0. Pe scurt (pentru owner)

Azi, o poză sau un mesaj din grupul de motorină ajunge pe o alimentare Rompetrol printr-un lanț cu șapte puncte slabe: mesajul e identificat după **numele
afișat în agenda telefonului** (se schimbă cu agenda asistentului), parserul **pierde** sau **lipește** mesaje la formate neașteptate, potrivirea cu tranzacția
**ignoră litrii și ora**, scrierile se fac **în mai mulți pași fără verificare** (o alocare făcută între timp poate fi suprascrisă), OCR-ul pozelor orfane
**înlocuia** poza și decizia manuală a alimentării, mesajele nealocate sunt **excluse definitiv** la următorul import, iar drepturile diferă între ecran, funcția
edge și Storage.

Ce propunem: **(1)** identitatea mesajului vine din grup + identificatorul WhatsApp (arhiva asistentului îl are); exporturile de pe telefon rămân pe o amprentă de
conținut **care nu contopește niciodată două mesaje** — dacă același mesaj a venit pe două căi, decide un om, și doar în perioada de tranziție; **(2)** un contract
explicit al formatului, cu liniile nerecunoscute raportate, nu lipite, și cu arhiva refuzată când manifestul nu se potrivește cu conținutul; **(3)** potrivirea cere
vehicul + **litri** + **oră** în toleranțe aprobate de owner, iar orice ambiguitate — în ambele sensuri — merge la om; **(4)** tot ce se scrie legat (alocare +
dovadă + stare mesaj) se scrie **o dată, pe server**, cu verificarea că sursele (mesajul, poza aleasă, alimentarea) nu s-au schimbat de la propunere; o sursă
schimbată **expiră** propunerea în loc să atașeze; **(5)** OCR-ul doar **propune**, pe o cale de server separată de ce poate scrie un client; **(6)** mesajele au
stări explicite, se **îmbogățesc** la reimport (poză sosită ulterior, editare, ștergere) și se **reiau** când apare tranzacția; **(7)** un singur predicat de drept
înlocuiește politicile de azi (nu se adaugă peste ele), iar tabelele noi nu se pot scrie decât prin funcțiile serverului; **(8)** lanțul dovezii bon → autor →
oră → grup → arhivă e păstrat cu amprente și cu fiecare arhivă care a adus mesajul; **(9)** toate citirile sunt paginate complet, cu control de completitudine.

Ordinea: F0 (OCR doar propunere, cod, PR deschis), F1 (drepturi: predicatul înlocuiește politicile vechi), F2 (parser + contract de format, fără BD), F3a
(registrul arhivelor și mesajelor — infrastructură, fără consumatori), F3b (ecranul de reconciliere, pentru tranziție), F4a (timpul tranzacției + potrivirea v2 +
schema propunerilor), F4b (propuneri + confirmare atomică + ecranul de confirmare; importul scrie **și** în registrul nou, **și** în tabelul vechi), F4c (OCR-ul
scrie propuneri pe calea de server), F3c (importul nu mai scrie în tabelul vechi), F5 (reluare + reguli de reimport), F6 (OCR: revendicare, buget, schemă,
paginare), F7 (locul sursei automate Rompetrol), F8 (curățenie). Deciziile care îi revin owner-ului sunt în §5.

## 1. Ce există azi (inventar din repo)

| Piesă | Unde | Ce face azi |
|---|---|---|
| Ecranul de import | `src/ImportWhatsAppModal.jsx` | citește un `.zip` exportat din WhatsApp (ultimul `.txt` din arhivă), parsează mesajele (Android `M/D/YY, H:MM - Autor: text`; iOS `[ZZ.LL.AAAA, HH:MM:SS] Autor: text`), detectează șantier / vehicul / litri / subcontractor din text, potrivește cu `v_alimentari_fara_santier` (Rompetrol, același vehicul, ±96 h, fără litri), aplică: `UPDATE logistica_alimentari` pe id, urcă poza (`upsert: true`), jurnal `whatsapp_imports_log`, hash-uri în `whatsapp_messages_processed` |
| Potrivirea | `src/lib/logisticaPrB.js` (`matchWhatsAppUnic`) | perechi (alimentare, mesaj) pe vehicul + șantier detectat + ±96 h, rezervate în ordinea distanței; `autoConfirm` pe format strict + scor ≥ 0,95 |
| OCR-ul orfanilor | **după F0**: `supabase/functions/wa-ocr-propuneri/` (fost `detect_plate_orphan_msgs`, care rămâne stub 410; poarta în `acces.ts`; publicat cu `verify_jwt=false`, poarta reală e în cod) | plăcuța din poză (Haiku), vehicul, alimentare candidată; **doar propunere pe mesaj**, cu sonda de versiune din ecran |
| Confirmarea umană | `src/ConfirmareAITab.jsx` | listează alimentările cu `sursa_alocare_santier IN ('whatsapp_external_pending','plate_ai_orphan')`; confirmă / respinge prin `UPDATE` direct pe id (fără CAS) |
| Importul Rompetrol | `src/ImportRompetrolModal.jsx` | Excel din portalul Fill&Go (manual); scrie `data_alimentare` ca **dată** (ora se parsează doar pentru potrivirea cu QR, nu se stochează); jurnal `logistica_importuri_rompetrol` |
| Alocarea manuală | `src/alimentariAlocare.js` | **modelul bun existent**: citiri pe chei (`paginareKeyset`), `UPDATE … .eq('id').is('site_id', null).select('id')` = CAS, 0 rânduri = conflict |
| Bucket | `whatsapp-motorina-bonuri` | politici (din snapshotul de test `supabase/tests/izometrie_e3_schelet_baseline.sql`, **nu dovedesc producția**): SELECT / INSERT / UPDATE **permisive** pentru owner sau rol `admin_logistica`, DELETE doar owner; fără verificarea modulului, fără restricție pe cale |

Tabelele WhatsApp **nu au definiția în migrări** (sunt create înaintea repo-ului de migrări). Din cod știm doar:

- `whatsapp_messages_processed`: `id`, `msg_hash` (UNIQUE — `onConflict: 'msg_hash'`), `msg_dt`, `autor` (numele afișat), `caption_preview` (≤ 200 caractere),
  `status` (CHECK `whatsapp_messages_processed_status_check`; valori scrise azi: `matched`, `ambig`, `no_match`, `skipped`, `pending_plate_detection`), `photo_path`,
  `alimentare_id` (FK → `logistica_alimentari`), `plate_detected`, `detection_confidence`, `import_log_id` (FK → `whatsapp_imports_log`, nescris de cod). **Nu are
  grupul** și nu are textul complet: reconcilierea cu istoricul (§3.2) folosește doar ce există (minut, prefixul de 200 de caractere, prezența pozei, numele afișat ca
  indiciu) și nu scrie nimic în acest tabel.
- `whatsapp_imports_log`: `uploaded_by`, `uploaded_at`, `filename`, `filesize_bytes`, `total_messages`, `messages_processed`, `alimentari_matched`,
  `alimentari_ambigue`, `alimentari_nematched`, `date_range_start/end`, `status`, `observatii`.
- `logistica_alimentari` (coloanele atinse): `site_id`, `active_id`, `data_alimentare` (dată), `cantitate_litri`, `statie_combustibil`, `card_combustibil`,
  `whatsapp_caption`, `whatsapp_autor`, `whatsapp_msg_dt`, `whatsapp_poza_path`, `sursa_alocare_santier` (valori: `manual`, `whatsapp`, `format_strict`,
  `whatsapp_external_pending/confirmed/rejected`, `plate_ai_orphan`), `ocr_status` (`pending`, `no_poza`, `accepted_manual`, `rejected_manual`, …), `ocr_data`,
  `ocr_validated_at`, `ocr_decided_by/at`, `aloc_santier_de/la`, `qr_status`.
- Vederi: `v_alimentari_fara_santier`, `v_whatsapp_analytics` (definiții necunoscute în repo).

**De citit pe producție, read-only, de către chat, înaintea feliilor F1 și F3a** (nu se ghicește; L14/L15; inventarul = același instantaneu pentru toate):
1. `whatsapp_messages_processed`, `whatsapp_imports_log`: coloane + tipuri + NOT NULL + DEFAULT, CHECK-uri (lista exactă a statusurilor), UNIQUE, FK-uri (cu
   regula ON DELETE / ON UPDATE), indexuri, RLS (ENABLE / FORCE) + toate politicile (qual și with_check deparsate, PERMISSIVE / RESTRICTIVE), GRANT-uri pe tabel
   **și pe coloane**, privilegii pe secvențe, proprietar, trigger-e (funcție, momentul, WHEN, stare) și dependențele tranzitive ale funcțiilor lor;
2. `logistica_alimentari`: politicile RLS reale, trigger-ele (tot lanțul: ce scriu, ce tabele ating), FK-urile care o referă (și cu CASCADE), GRANT-uri pe
   coloane, dacă există coloană de timp al tranzacției (`tranzactie_la` / `ora_alimentare` — în migrări nu există), proprietar;
3. bucket-ul `whatsapp-motorina-bonuri`: politicile reale din `storage.objects` (deparsate, cu PERMISSIVE / RESTRICTIVE), configurația (MIME, mărime, public /
   privat), numărul de obiecte pe prefix (`orphan/`, `AAAA-LL/`);
4. definițiile `v_alimentari_fara_santier` și `v_whatsapp_analytics` (+ `security_invoker`, proprietar, ce tabele ating);
5. helperii de drept pe Logistică (`fn_logistica_poate_scrie` / `fn_logistica_poate_sterge` din designul LOT C D1): există? corpul, atributele, ACL;
6. numărătoare: rânduri pe status în `whatsapp_messages_processed`, câte au `alimentare_id`, câte au `photo_path` sub `orphan/`; alimentări Rompetrol fără
   șantier; alimentări cu `whatsapp_poza_path` dar fără mesaj corespunzător; conturile cu rol `admin_logistica` și nivelul lor pe modulul `logistica` (cine ar
   pierde accesul la F1);
7. un export Fill&Go real (anonimizat): există o coloană de referință a tranzacției / bonului? (§3.13).

## 2. Constatările auditului → unde se rezolvă

| # | Constatare (06.12.2026) | Rezolvare | Felia |
|---|---|---|---|
| P1-1 | parser: formate de dată / oră, validare calendaristică, linii nerecunoscute lipite la mesajul anterior, evenimente de sistem netratate | contract de format (§3.3) cu bloc de linii nerecunoscute, evenimente = antete fără autor, manifestul validat, arhiva refuzată la neconcordanțe, ora duplicată de toamnă marcată | F2 |
| P1-2 | identitatea mesajului = nume afișat + minut + 50 caractere | identitate (grup, id WhatsApp); amprenta nu contopește niciodată; reconciliere doar umană și doar pe perioada de tranziție | F3a, F3b |
| P1-3 | potrivirea Rompetrol fără litri / oră; preconfirmare pe euristică | potrivire pe vehicul + litri + timp cu toleranțe aprobate; ambiguitatea în ambele sensuri → om; revalidare pe server | F4a, F4b (+ `tranzactie_la`) |
| P1-4 | `UPDATE` fără CAS, scrieri neatomice, 0 rânduri = succes | un RPC per intenție; sursele verificate la confirmare (mesaj, atașament, alimentare) cu expirare durabilă; refuzurile fără urmă = excepție; cheie de intenție revendicată întâi | F4b |
| P1-5 | OCR-ul suprascrie poza / decizia manuală, mai multe bonuri pe o alimentare | doar propunere (F0, gata); atașare doar prin RPC-ul de confirmare; propunerile OCR doar pe calea de server, cu sursele citite înaintea OCR-ului | F0, F4b, F4c |
| P1-6 | `ambig` / `no_match` excluse definitiv la reimport; poză absentă = pierdută | stări explicite, îmbogățire la reimport (poză, editare, ștergere), reluare | F3a, F5 |
| P1-7 | drepturi diferite UI / edge / Storage; nivelul de acces necitit în edge | un predicat care **înlocuiește** politicile vechi (nu se adaugă peste ele); tabelele noi fără scriere directă; urcarea pozelor prin server | F1, F3a |
| P2-8 | citiri fără paginare completă, `.in()` uriaș, eroare ignorată | `paginareKeyset` cu control de completitudine (§3.12) | F2 (ecran), F6 (edge) |
| P2-9 | lanțul bon–autor–oră incomplet (grup, arhivă, text brut, `import_log_id`) | registrul arhivelor + mesajelor, fiecare arhivă care a adus mesajul, atașamentul exact confirmat (§3.11) | F3a, F4b |
| P2-10 | OCR fără revendicare, buget, schemă completă | revendicare cu expirare, rezervare de cost, schemă (parțial în F0) | F6 |
| P3-11 | indicatori UI care sugerează dovadă completă | etichete derivate din starea reală (propus / confirmat / dovadă lipsă / sursă schimbată) | F4b |

## 3. Modelul țintă

### 3.1 Sursele

1. **Arhiva WhatsApp** a unui grup de raportare (câte unul pe lot + grupul Rompetrol). Două origini: (a) exportul de pe telefon (azi), fără identificatori;
   (b) **arhiva asistentului firmei**, zilnic, câte una pe grup, cu interval explicit și suprapunere peste ziua precedentă. Formatul `.txt` rămâne cel al
   exportului WhatsApp (citibil de om), iar asistentul adaugă un **manifest** (§3.3) cu identificatorii pe care exportul nu-i are. **Autoritatea**: pentru arhivele
   asistentului manifestul e sursa; `.txt` e control (decizie owner, §5). După **linia de tăiere** (prima arhivă a asistentului pe un grup), exporturile de pe
   telefon pentru acel grup sunt excepție (ex. asistentul a fost indisponibil) și intră întotdeauna prin reconciliere (§3.2).
2. **Tranzacțiile Rompetrol**: azi din Excelul portalului Fill&Go, manual. O sursă automată (API / raport pe mail) se discută separat; specificația nu depinde
   de ea, dar îi lasă locul (§3.13).

### 3.2 Identitatea mesajului

- **Identitatea tare**: `(grup_cheie, wa_mesaj_id)` — identificatorul mesajului dat de WhatsApp, prezent în manifestul asistentului. Stabilă la schimbarea agendei,
  a numelui afișat, a recomprimării pozei, a editării textului. **Singura unicitate impusă în BD** (`UNIQUE (grup_cheie, wa_mesaj_id)`).
- **Mesajele fără id** (exporturi de pe telefon): identitatea lor în BD e **rândul** (`id` propriu), nu amprenta. În aceeași arhivă, două linii-antet sunt două
  mesaje, chiar dacă au același text și același minut (poziția în fișier le deosebește: `arhiva_id + nr_linie`). Amprenta de conținut
  `sha256(grup_cheie | ts_local la minut | text_norm complet | nr_atasamente)` e **doar un indiciu** (index ne-unic, coloana `amprenta_coliziune` marcată când
  două rânduri o împart) — **niciodată** un criteriu de contopire automată (r2 P1-1).
- **Regula „același mesaj”** la înregistrarea unei arhive (`fn_wa_arhiva_inregistreaza`):
  1. mesajul are `wa_mesaj_id` și există rândul cu același `(grup, wa_mesaj_id)` → **același** (îmbogățire, §3.9);
  2. mesajul are `wa_mesaj_id`, nu există rândul, iar intervalul arhivei **nu se suprapune** cu nicio arhivă fără id (de pe telefon) a aceluiași grup → **nou
     sigur**, intră direct la potrivire (`nou`) — cazul normal, zilnic, fără intervenție umană (r2 P1-7);
  3. mesajul are `wa_mesaj_id`, nu există rândul, dar intervalul arhivei se suprapune cu arhive fără id ale grupului (tranziția telefon → asistent) → se caută
     **candidați** printre rândurile fără id ale grupului cu același minut local **și** (același text nevid **sau** același număr de atașamente); zero candidați →
     `nou`; ≥ 1 candidat → `de_reconciliat`, cu lista candidaților — **decide un om** (F3b), nimic automat; până atunci rândul nu intră la potrivire;
  4. mesajul **nu are** id (export de telefon): înainte de linia de tăiere → `nou` (ca azi); după linia de tăiere → `de_reconciliat` dacă există rânduri cu id în
     același minut local și (același text nevid sau același număr de atașamente), altfel `nou`.
- **Reconcilierea** (`fn_wa_reconciliere_decide`): omul alege „același” (rândul cu id absorbe atașamentele și versiunile celui fără id; cel fără id → `contopit`,
  cu `contopit_in`) sau „diferit” (ambele rămân, ambele `nou`). Ecranul oferă acceptarea **în bloc** a perechilor cu text nevid identic + minut + număr de
  atașamente — tot o decizie umană, pe listă vizibilă, nu o regulă de server.
- **Istoricul vechi** (`whatsapp_messages_processed`): nu se scrie în el. Perechile candidate cu rândurile vechi din intervalul de tranziție se calculează din ce
  există acolo (același minut, prefixul de 200 de caractere egal cu începutul textului, prezența pozei; numele afișat doar ca indiciu — grupul nu există în tabelul
  vechi, deci candidații se arată pe toate grupurile) și le decide un om. „Același” → `wa_mesaje.legacy_msg_hash` = hash-ul vechi; dacă rândul vechi are
  `alimentare_id`, mesajul nou devine `alocat` printr-o propunere `tip = 'istoric'` confirmată pe acea alimentare (dovada există deja acolo; mesajul nu mai poate
  fi propus altundeva). „Diferit” → `nou`; alimentarea deja alocată istoric are `site_id` și nu mai e candidată, deci mesajul nu o poate „reutiliza”; riscul rămas
  (aceeași poză pe două alimentări printr-o decizie umană greșită) e arătat în ecran prin poza alăturată.
- **Autorul**: `autor_cheie = sha256(grup_cheie | identificator WhatsApp al expeditorului)` (din manifest; numărul de telefon nu se stochează) + `autor_afisat`
  (eticheta din arhivă, informativă). Legătura autor_cheie → angajat o face un om (tabel `wa_autori`), opțional; numele afișat **nu participă** la nicio decizie.

### 3.3 Contractul de format al arhivei

**Formatul nativ (telefon)**, acceptat explicit, fiecare linie-antet ancorată `^…$` (L13), după ce se scot de la începutul liniei spațiile și marcajele invizibile
(LRM / RLM / BOM):
- Android (en-US): `M/D/YY, H:MM - Autor: text` și `M/D/YYYY, H:MM AM/PM - Autor: text`;
- Android (ro / 24 h): `DD.MM.YYYY, HH:MM - Autor: text`;
- iOS: `[DD.MM.YYYY, HH:MM:SS] Autor: text`.
Data se validează **calendaristic** (luna 1–12, ziua validă în lună). Ordinea zi/lună pentru Android **se declară în ecran** (lună/zi sau zi/lună); arhiva e
analizată în ambele ordini: dacă ordinea declarată dă vreo dată invalidă, arhiva e **refuzată** cu lista liniilor; dacă ambele ordini sunt valide pe toată arhiva și
diferă (toate zilele ≤ 12), arhiva e marcată `ordine_ambigua` și omul confirmă ordinea pe un eșantion afișat (nu se asumă). Fusul: ora din export e ora locală a
telefonului; se interpretează ca `Europe/Bucharest`. **Ora duplicată** la trecerea la ora de iarnă: în `Europe/Bucharest` se repetă intervalul **03:00–04:00**
(04:00 EEST → 03:00 EET); un antet fără fus din acel interval, în ziua schimbării, primește `ora_ambigua = true` și **ambele** timestamp-uri posibile (`ts` și
`ts_alternativ`): identitatea nu suferă (data + minutul rămân), potrivirea folosește ambele, iar clasa nu poate fi A (r2 P1-2). Manifestul are fus explicit, deci
nu e ambiguu.

**Formatul asistentului** (fix, independent de limba WhatsApp Web): `_chat.txt` în formatul iOS de mai sus **plus** `manifest.json`:

```
{ "versiune": 1, "generator": "asistent", "grup_cheie": "<sha256 al identificatorului grupului>", "grup_nume": "…",
  "interval": { "de_la": "2026-12-01T00:00:00+02:00", "pana_la": "2026-12-02T00:00:00+02:00" },
  "mesaje": [ { "wa_mesaj_id": "…", "autor_cheie": "…", "autor_afisat": "…", "ts": "2026-12-01T07:14:33+02:00", "text": "…",
               "atasamente": [ { "fisier": "…jpg", "sha256": "…", "octeti": 123456, "mime": "image/jpeg" } ],
               "editat_la": null, "sters": false, "citeaza": null } ],
  "evenimente_sistem": 3, "total_linii_txt": 412 }
```
**Reguli obligatorii ale manifestului** (încălcarea = arhiva refuzată întreagă, nimic scris; L12/L13): `wa_mesaj_id` unice; fiecare atașament declarat există în
arhivă și are exact `sha256` și `octeti` declarate; fiecare fișier imagine din arhivă e declarat de exact un mesaj; `ts` cu fus explicit, în interval; numărul de
mesaje din manifest = numărul de antete cu autor din `.txt`, iar pentru fiecare mesaj textul din `.txt` (după normalizare) = textul din manifest; `total_linii_txt`
= liniile fișierului. Textul din manifest e **sursa**; `.txt` e controlul. **Recuperarea după refuz**: arhiva refuzată nu lasă nimic în BD sau Storage (nimic nu
se urcă înaintea validării); asistentul regenerează arhiva și importul se repetă; motivul refuzului (regula + linia / fișierul) e arătat omului.

**Linii nerecunoscute, continuări, evenimente.** După scoaterea marcajelor invizibile: o linie e **antet** dacă se parsează complet într-unul din formate; e
**eveniment de sistem** dacă are forma unui antet (dată + oră) **fără** segmentul `Autor:` (criptare, intrare / ieșire din grup, schimbare de subiect, „ai șters
acest mesaj”) — evenimentele se numără și se păstrează ca text, nu intră la mesaje; e **antet nerecunoscut** dacă începe ca o dată (cifre + `/` sau `.`, sau
`[` + cifre) dar nu se parsează → deschide un **bloc nerecunoscut**: liniile următoare fără antet se adună în acest bloc (nu la mesajul anterior) până la următorul
antet valid; e **continuare** a mesajului anterior doar dacă nu e niciuna dintre cele de mai sus și mesajul anterior e un mesaj valid. `<Media omitted>` /
„Imagine omisă” **în corpul unui mesaj cu autor** = atașament lipsă din arhivă (`atasament_lipsa`, mesajul rămâne, `esec_media`), nu eveniment. Un mesaj **editat**
(în manifest) se înregistrează ca versiune nouă a aceluiași `wa_mesaj_id` (textul vechi rămâne în istoric); un mesaj **șters** marchează mesajul `sters_de_autor`
(efectele: §3.7, §3.9).

**Completitudine** (L12): `total_linii = antete + continuări + evenimente + linii_nerecunoscute` se verifică identic **și** numărul de mesaje pe zi se compară
cu manifestul (când există); fără manifest, arhiva e `completă = false` câtă vreme există blocuri nerecunoscute nelămurite de un om. Atașamentele menționate se
numără față de fișierele din arhivă; dintre mai multe atașamente ale aceluiași mesaj se păstrează **toate**. Fișierul `.txt` se alege explicit (dacă sunt mai
multe, omul alege).

### 3.4 Timpul

Totul `timestamptz`, interpretat și afișat în `Europe/Bucharest`. Ferestrele de potrivire se calculează pe timestamp (F0 folosește ziua în fusul României; F4a
trece pe timestamp).

### 3.5 Tabelele noi (migrări NEAPLICATE, revenire în `supabase/revenire/`)

Tabelele vechi (`whatsapp_messages_processed`, `whatsapp_imports_log`) **rămân** (istoric + dedup pe perioada de dinaintea liniei de tăiere); importul scrie în
ele până la F3c (dublu, din F4b), apoi doar în registrul nou. Toate tabelele noi: `ENABLE RLS` + `FORCE`; **`authenticated` are doar SELECT** (politica pe predicatul
§3.10); INSERT / UPDATE / DELETE **nu sunt acordate** clientului deloc — orice scriere trece prin RPC-urile `SECURITY DEFINER` (§3.7), deci imutabilitatea
coloanelor de decizie nu depinde de RLS. Coloanele de proveniență (`incarcat_de`, `propus_de`, `confirmat_de`) le scrie RPC-ul din `auth.uid()`.

| Tabel | Rol | Coloane (esențial) | Unicitate / FK |
|---|---|---|---|
| `wa_grupuri` | grupurile de raportare | `cheie` (sha256 identificator), `nume`, `activ`, `linie_taiere` (prima arhivă a asistentului) | `cheie` |
| `wa_arhive` | o arhivă importată | `grup_cheie`, `origine` (`telefon` / `asistent`), `interval_de_la/pana_la`, `sha256_zip`, `sha256_txt`, `sha256_manifest`, `nume_fisier`, `octeti`, `linii_total/antete/continuari/evenimente/nerecunoscute`, `mesaje_total/noi/existente/imbogatite/de_reconciliat`, `completa`, `ordine_data`, `incarcat_de`, `incarcat_la`, `cheie_intentie` | `sha256_zip`; `cheie_intentie` |
| `wa_mesaje` | un mesaj | `grup_cheie`, `wa_mesaj_id` (nullable), `arhiva_id` (prima), `nr_linie` (în prima arhivă), `amprenta`, `amprenta_coliziune` bool, `autor_cheie` (nullable), `autor_afisat`, `ts`, `ts_alternativ` (nullable), `ora_ambigua` bool, `text_brut`, `text_norm`, `stare` (§3.9), `versiune` int (+1 la orice scriere, prin RPC), `legacy_msg_hash` (nullable), `contopit_in` (nullable), `sters_de_autor`, `editat_la` | `(grup_cheie, wa_mesaj_id)` unde `wa_mesaj_id IS NOT NULL`; `(arhiva_id, nr_linie)`; index pe `(grup_cheie, amprenta)` |
| `wa_mesaje_versiuni` | istoricul textului | `mesaj_id`, `versiune_text`, `text_brut`, `arhiva_id`, `editat_la` | `(mesaj_id, versiune_text)` |
| `wa_mesaje_arhive` | fiecare arhivă **înregistrată** care a adus mesajul | `mesaj_id`, `arhiva_id`, `ce_a_adus` (`nou` / `atasament` / `editare` / `stergere` / `confirmare`) | `(mesaj_id, arhiva_id)` |
| `wa_atasamente` | pozele unui mesaj | `mesaj_id`, `sha256`, `cale_storage` (`mesaje/<grup>/<AAAA-LL>/<sha256>.<ext>`), `mime`, `octeti`, `fisier_declarat`, `arhiva_id`, `prezent`, `versiune` | `(mesaj_id, sha256)`; `cale_storage` |
| `wa_linii_nerecunoscute` | blocurile neînțelese | `arhiva_id`, `nr_linie`, `text` (blocul întreg), `lamurit_de/la`, `decizie` (`ignorat` / `mesaj` + `wa_mesaj_id`) | `(arhiva_id, nr_linie)` |
| `wa_propuneri` (schema în F4a, scrieri în F4b) | legătura propusă mesaj (+ atașament) → alimentare | `mesaj_id`, `mesaj_versiune`, `atasament_id` (nullable: mesaj fără poză), `atasament_versiune`, `alimentare_id` (nullable în clasa C), `alimentare_amprenta`, `candidati` jsonb (clasa C: lista cu amprentele lor), `tip` (`text` / `ocr` / `istoric`), `clasa` (`A`/`B`/`C`), `vehicul_id`, `litri_mesaj`, `delta_minute`, `delta_litri`, `scor` jsonb, `versiune_detector` (OCR), `stare` (`propus` / `confirmat` / `respins` / `expirat`), `motiv`, `propus_de`, `confirmat_de/la`, `sursa_schimbata_la`, `versiune` | parțial: `(alimentare_id)` unde `stare IN ('propus','confirmat') AND alimentare_id IS NOT NULL` — **o dovadă pe alimentare**; `(mesaj_id, atasament_id)` unde `stare IN ('propus','confirmat')` (NULLS NOT DISTINCT) — un mesaj cu mai multe bonuri poate ajunge pe mai multe alimentări, câte un atașament fiecare (§5.7); FK `alimentare_id → logistica_alimentari ON DELETE RESTRICT`, `mesaj_id → wa_mesaje ON DELETE RESTRICT`, `atasament_id → wa_atasamente ON DELETE RESTRICT` |
| `wa_actiuni` | jurnalul intențiilor (idempotență) | `cheie` uuid, `tip`, `payload_hash`, `rezultat` jsonb, `de`, `la` | `cheie`; aceeași cheie + alt hash = refuz (L04) |
| `wa_autori` | autor_cheie → angajat (opțional) | `autor_cheie`, `employee_id`, `setat_de/la` | `autor_cheie` |
| `wa_parametri` | toleranțele potrivirii, cu istoric | `cheie`, `valoare`, `valabil_de_la`, `setat_de` | `(cheie, valabil_de_la)` |

Pe `logistica_alimentari`: coloana nouă `tranzactie_la timestamptz` (nullable), scrisă de importul Rompetrol din timestamp-ul Excelului (și de sursa automată);
`data_alimentare` rămâne pentru tot ce o citește azi; coloana `dovada_schimbata` text (nullable: `editat` / `sters`, §3.7). **Amprenta alimentării**
(`fn_wa_alimentare_amprenta(id)` = `sha256(active_id | tranzactie_la | data_alimentare | cantitate_litri | site_id | whatsapp_poza_path | ocr_status)`) e ce
verifică confirmarea că sursa nu s-a schimbat.

### 3.6 Potrivirea (text și OCR)

Candidat pentru un mesaj = alimentare a **aceluiași vehicul**, `site_id IS NULL`, fără dovadă (`whatsapp_poza_path IS NULL`, `ocr_status` nu e decizie manuală), cu:
- **timp**: `|ts_mesaj − tranzactie_la| ≤ T_min` (parametru; propunere 360 min) când `tranzactie_la` există (cu `ora_ambigua`: oricare dintre `ts` / `ts_alternativ`);
  altfel aceeași zi calendaristică (Europe/Bucharest) ± 1 zi, marcat `timp_doar_zi`;
- **litri**: `|litri_mesaj − cantitate_litri| ≤ max(L_abs, L_rel × cantitate_litri)` (parametri; propunere 2 L și 3 %); mesaj fără litri = `litri_lipsa`;
- **șantier**: detectat din text pe aliasurile șantierelor (ca azi); OCR nu dă șantier → omul îl alege la confirmare.

**Ambiguitatea e în ambele sensuri.** Pentru un lot (mesajele analizate acum **plus** toate mesajele `propus` / `ambiguu` vii din același grup și fereastră) se
construiește graful mesaj ↔ alimentare pe regulile de mai sus, **fără** a scoate alimentările cu propuneri vii: o pereche e **clasa A** doar dacă mesajul are exact o
alimentare candidată **și** alimentarea are exact un mesaj candidat (în graf) **și** timpul e pe timestamp, litrii în toleranță, formatul strict, fără
`ora_ambigua`; **B** = pereche unică în ambele sensuri, dar `timp_doar_zi` / `litri_lipsa` / `ora_ambigua` → propunere; **C** = orice nod cu ≥ 2 muchii, sau o
alimentare care are deja o propunere vie de la alt mesaj → propunere **fără** alimentare, cu lista candidaților (și amprentele lor) — omul alege ținta; **D** =
mesaj fără nicio alimentare candidată → `in_asteptare_tranzactie`. Excluderea unei alimentări pentru că e deja propusă **nu** transformă un C într-un A. OCR = mereu
propunere (niciodată A). Scorul se stochează pe componente, nu ca procent (L11). Parametrii stau în `wa_parametri` cu istoric.

**O singură definiție** (L19): regulile de candidat și clasele sunt o funcție JS pură (`src/lib/whatsappPotrivire.js`) pentru ecran **și** o funcție SQL
(`fn_wa_candidati(mesaj_id)` / `fn_wa_clasa(...)`) pe care RPC-ul o rulează sub lock la scrierea propunerilor și la confirmare; **testul de paritate** rulează
același tabel de cazuri (JSON în repo) prin ambele.

### 3.7 Scrieri atomice pe server (L01–L06)

Toate scrierile trec prin RPC-uri `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE EXECUTE FROM PUBLIC`; identitatea = `auth.uid()` (NULL =
refuz); dreptul = predicatul §3.10, verificat **după** lock (L01). **Două feluri de rezultat negativ** (r2 P1-3), fixate în contractul fiecărui RPC:
- **refuz fără urmă** = `RAISE EXCEPTION` cu `ERRCODE 'P0001'` și mesaj `WA_REFUZ:<cod>` (drept lipsă, cheie refolosită cu alt hash, versiune de propunere veche =
  `CONFLICT`, atașament străin, arhivă existentă, manifest neconcordant): excepția anulează **toate** scrierile tranzacției, inclusiv revendicarea cheii;
- **rezultat negativ persistat** = RPC-ul **nu aruncă**, scrie doar starea negativă durabilă (+ jurnalul) și întoarce `{ ok: false, cod }`: singurul caz e
  `SURSA_SCHIMBATA` la confirmare (propunerea → `expirat`, `sursa_schimbata_la`), când încă **nu s-a scris nimic pe alimentare** (verificarea surselor precede
  orice scriere pe `logistica_alimentari`), deci nu există nimic de anulat.
Rezultatul de succes = jsonb cu id-urile și versiunile noi.

**Ordinea lock-urilor, aceeași în toate RPC-urile** (scrisă în comentariul fiecăruia): (0) revendicarea cheii de intenție: `INSERT INTO wa_actiuni … ON CONFLICT
(cheie) DO NOTHING RETURNING`; dacă nu întoarce rând → `SELECT` pe cheie: același `payload_hash` → se întoarce `rezultat`-ul memorat (idempotent), alt hash →
refuz `CHEIE_REFOLOSITA`; (1) `pg_advisory_xact_lock(hashtext(grup_cheie))`; (2) `logistica_alimentari … FOR NO KEY UPDATE ORDER BY id` (toate alimentările atinse
de lot); (3) `wa_mesaje … FOR UPDATE ORDER BY id`; (4) `wa_atasamente … FOR UPDATE ORDER BY id`; (5) `wa_propuneri … FOR UPDATE ORDER BY id`; (6) scrieri; (7)
`UPDATE wa_actiuni SET rezultat`. **Plafon de lot**: un apel atinge cel mult 200 de mesaje (refuz `LOT_PREA_MARE` peste), clientul împarte; `SET LOCAL
lock_timeout = '5s'` în fiecare RPC → `55P03` = „ocupat, reia” (nimic scris), nu așteptare ținând lock-uri. Lock-urile implicite: FK-urile din `wa_propuneri` iau
`FOR KEY SHARE` pe rânduri deja blocate la (2)–(4); trigger-ele existente pe `logistica_alimentari` (de citit pe producție, §1) se inventariază înainte de F4b —
dacă vreunul scrie în alt tabel, ordinea se extinde explicit.

**Versiunile capturate.** `fn_wa_propuneri_scrie` trece mesajul în `propus` / `ambiguu` (versiunea crește) și **abia apoi** scrie propunerea cu
`mesaj_versiune` = versiunea **rezultată**, `atasament_versiune` = versiunea curentă a atașamentului propus, `alimentare_amprenta` = amprenta curentă; confirmarea
compară exact cu aceste valori. Scrierea stării `alocat` la confirmare e **după** verificare, în același RPC, deci nu invalidează propria propunere.

| RPC | Face | Cine o poate executa |
|---|---|---|
| `fn_wa_arhiva_inregistreaza(p_cheie, p_arhiva, p_mesaje, p_linii)` | refuz `ARHIVA_EXISTENTA` dacă `sha256_zip` există (**singurul** rezultat pentru A→A: nimic scris, nici în `wa_mesaje_arhive`); mesajele după regula §3.2 (nou → INSERT; același → **îmbogățire**: atașamente noi pe `sha256`, versiune nouă de text dacă `editat_la` e mai nou, `sters_de_autor`, rând în `wa_mesaje_arhive`; candidat → INSERT `de_reconciliat`); liniile nerecunoscute; la `sters = true` sau text editat pe un mesaj cu propunere vie / confirmată → efectele din `fn_wa_mesaj_schimbat` (F4b; până atunci doar marcajul) | `authenticated` cu predicatul |
| `fn_wa_reconciliere_decide(p_cheie, p_mesaj_nou_id, p_tinta, p_versiuni)` | „același” (țintă = rând cu id sau `legacy_msg_hash`) / „diferit”, cu CAS pe versiuni | `authenticated` cu predicatul |
| `fn_wa_propuneri_scrie(p_cheie, p_mesaj_ids)` | **recalculează pe server** graful și clasele (`fn_wa_candidati`) sub lock-uri; scrie propunerile (`tip = 'text'`) cu versiunile capturate; refuză pe cele a căror alimentare are deja propunere vie (unicitatea parțială); mesajele trec în `propus` / `ambiguu` / `in_asteptare_tranzactie` | `authenticated` cu predicatul |
| `fn_wa_propuneri_scrie_ocr(p_cheie, p_uid, p_propuneri)` | aceeași scriere, `tip = 'ocr'`; fiecare propunere vine cu `mesaj_versiune` și `atasament_versiune` **citite de edge înaintea apelului AI**; dacă între timp s-au schimbat → acea propunere e refuzată (`SURSA_SCHIMBATA`, rezultat pe element, nimic scris pentru ea; costul OCR e pierdut, acceptat); `p_uid` = utilizatorul **verificat de edge** (JWT → `auth.getUser`) și re-verificat aici (predicatul §3.10) | **doar `service_role`** (REVOKE de la `authenticated`): proveniența „OCR” nu poate fi declarată de un client |
| `fn_wa_propunere_confirma(p_cheie, p_propunere_id, p_propunere_versiune, p_alimentare_id, p_atasament_id, p_site_id)` | verifică: propunerea `propus` cu versiunea dată (altfel `CONFLICT`, excepție); **atașamentul aparține mesajului propunerii și e `prezent`** (`wa_atasamente.mesaj_id = propunere.mesaj_id`, altfel `ATASAMENT_STRAIN`, excepție; r2 P1-5); în clasa C, `p_alimentare_id` e în `candidati`; apoi sursele: `wa_mesaje.versiune = mesaj_versiune`, `wa_atasamente.versiune = atasament_versiune`, `fn_wa_alimentare_amprenta(p_alimentare_id) = alimentare_amprenta` (sau amprenta candidatului din `candidati`) — altfel **rezultat persistat** `SURSA_SCHIMBATA` (propunerea → `expirat`); **abia apoi** scrie `logistica_alimentari` (site_id, `whatsapp_caption/autor/msg_dt`, `whatsapp_poza_path` = calea atașamentului ales, `sursa_alocare_santier = 'whatsapp_v2'`, `ocr_status = 'pending'`, `aloc_santier_de = auth.uid()`, `aloc_santier_la`) doar dacă `site_id IS NULL`, fără poză, fără decizie manuală; propunerea → `confirmat`; mesajul → `alocat`; celelalte propuneri vii pe aceeași alimentare → `expirat` (`inlocuit`) | `authenticated` cu predicatul |
| `fn_wa_propunere_respinge(p_cheie, p_propunere_id, p_versiune, p_motiv)` | propunerea → `respins`; mesajul → `ambiguu` (poate primi altă candidată) sau `ignorat` | `authenticated` cu predicatul |
| `fn_wa_mesaje_reia(p_cheie, p_mesaj_ids)` | `in_asteptare_tranzactie` / `ambiguu` / `esec_media` → `nou` | `authenticated` cu predicatul |
| `fn_wa_mesaj_schimbat(p_mesaj_id, p_ce)` (intern, din `fn_wa_arhiva_inregistreaza`, la `editat` sau `sters`) | propunerile vii ale mesajului → `expirat` (`mesaj_editat` / `mesaj_sters`); pentru propunerile **confirmate**: `logistica_alimentari.dovada_schimbata = p_ce`, `wa_propuneri.sursa_schimbata_la` — alocarea **rămâne**, omul decide (păstrează / reface), identic la editare și la ștergere (§5.6) | intern |

Clientul: cheia de intenție (UUID) se generează **înaintea** primului `await`, se scrie în `localStorage` pe cheie (o intrare per intenție), se refolosește la
retry; 5xx / timeout / rețea / `55P03` = **necunoscut** → se recitește starea din BD (sau se reapelează RPC-ul cu aceeași cheie, care întoarce rezultatul memorat),
nu se regenerează cheia, nu se declară nici succes nici eșec (L05). Ștergerea unei alimentări cu propunere / alocare confirmată e blocată de FK `RESTRICT`.

### 3.8 OCR-ul orfanilor (edge `wa-ocr-propuneri`)

- **F0 (PR #1290)**: doar propunere pe mesajul din tabelul vechi; nimic pe alimentări; CAS pe mesaj; erori verificate; schema răspunsului validată; slug nou
  (destinație distinctă de v5), ecranul pornește OCR-ul doar după sonda de versiune; `detect_plate_orphan_msgs` = stub 410.
- **F4c**: edge-ul verifică JWT-ul utilizatorului (ca azi), citește mesajul și atașamentul (**versiunile**) înaintea apelului AI, descarcă poza cu `service_role`,
  cheamă `fn_wa_propuneri_scrie_ocr` cu `service_role` și `p_uid` = utilizatorul verificat — calea de server cu rol verificat explicit (L08, excepția declarată),
  singura care poate scrie `tip = 'ocr'`; `versiune_detector` (prompt + model + praguri) intră în propunere (L03).
- **F6**: revendicare durabilă per mesaj (`ocr_lease_until`, `ocr_lease_token`, CAS la preluare și la eliberare — L03), rezervare de cost **înaintea** apelului
  plătit (rând în `ai_usage_log` cu `rezervat` → `consumat` / `cost_necunoscut`, fără retry automat la timeout — L22), limită de octeți pe poză înaintea apelului,
  răspunsul validat complet, coada citită pe chei.

### 3.9 Stările mesajului, îmbogățirea și reluarea

```
de_reconciliat ──(om: „diferit”)──► nou        de_reconciliat ──(om: „același”)──► contopit (rândul nou se închide, contopit_in)
nou ──► propus ──► alocat                      (confirmare: fn_wa_propunere_confirma)
 │        └──► ambiguu (respins / clasa C / propunere expirată) ──► propus (omul alege ținta) | ignorat (motiv)
 ├──► in_asteptare_tranzactie (clasa D) ──► nou (fn_wa_mesaje_reia: la importul Rompetrol următor sau manual)
 ├──► cesiune (subcontractor, ca azi)
 ├──► esec_media (poză declarată, lipsă din arhivă) ──► nou (când o arhivă nouă aduce poza: îmbogățire)
 ├──► fara_continut (fără text util, fără poză)
 └──► ignorat (decizie umană, cu motiv)
oricare ──(editat / sters în manifest)──► + editat_la / sters_de_autor; propunerile vii expiră (mesajul → ambiguu); alocarea confirmată rămâne cu dovada_schimbata
```
„**Mesaj cunoscut**” (există în `wa_mesaje`) ≠ „**procesare încheiată**” (`alocat`, `cesiune`, `ignorat`, `fara_continut`, `contopit`). **Reimportul îmbogățește**:
aceeași arhivă (A→A) = refuz `ARHIVA_EXISTENTA`, nimic scris; arhiva asistentului peste exportul de telefon (A→B) = tranziție → reconciliere umană (§3.2), apoi
rândul cu id primește atașamentele lipsă, versiunile editate, marcajele de ștergere — niciodată o a doua alocare; invers (B→A, export de telefon după linia de
tăiere) = `de_reconciliat` când există rânduri cu id în același minut, altfel `nou`; un export de telefon nu poate strica un rând cu id. Tabelul vechi nu se mai
folosește la dedup după F3c.

### 3.10 Drepturi aliniate (F1)

Un singur predicat în BD, `fn_logistica_import_motorina_drept()` (`sql`, `STABLE`, `SECURITY DEFINER`, EXECUTE doar `authenticated` / `service_role`):
`is_owner` **sau** intrare în `user_module_access` pe modulul exact `logistica` cu `access_level = 'admin'` (rolul singur nu ajunge — regula de acces dual). Dacă
pe producție există deja `fn_logistica_poate_sterge` cu aceeași regulă, se refolosește. Folosit identic în: **ecran** (butonul citește
`rpc('fn_logistica_import_motorina_drept')`), **edge** (`acces.ts` cheamă același RPC cu JWT-ul utilizatorului; azi edge-ul acceptă `admin_logistica` cu nivel
`viewer` — se închide), **RLS** și **Storage**.

**Politicile vechi se înlocuiesc, nu se dublează** (r2 P1-6): politicile permisive se combină prin OR, deci o politică nouă nu restrânge nimic câtă vreme cea veche
rămâne. F1 **rescrie** (DROP + CREATE, în aceeași tranzacție, cu numele vechi ca să nu rămână două) fiecare politică existentă pe `storage.objects` pentru bucket și
pe cele două tabele vechi, păstrând **operațiile și prefixele** de azi (ca uploaderul curent cu `upsert: true` să continue să funcționeze), dar cu `qual` /
`with_check` = predicatul. Cine are azi rolul `admin_logistica` fără nivel `admin` pe modul **pierde** accesul la import la F1 — consecință intenționată, listată
din inventar (§1, pct. 6) și acordată explicit de owner dacă trebuie (§5.3). Pozele noi (din F3a) **nu se mai urcă din browser**: funcția edge `wa-atasament-urca`
(JWT verificat + predicat) primește octeții, calculează `sha256`, scrie cu `service_role` la calea pe conținut și înregistrează atașamentul prin RPC — hash-ul e
verificat de server, nu declarat de client; `authenticated` are pe prefixele noi doar SELECT; DELETE rămâne owner. Obiectele urcate dar neînregistrate (edge-ul a
scris, RPC-ul a picat) se găsesc printr-o interogare de întreținere (obiecte sub `mesaje/` fără rând în `wa_atasamente`, mai vechi de 24 h) și se raportează
(ștergerea = decizie owner, F8); reîncercarea urcării e idempotentă (aceeași cale pe conținut). Testat cu utilizator non-owner (`SET LOCAL ROLE authenticated` +
`request.jwt.claim.sub`) pe fiecare cale (L25).

### 3.11 Dovada (F3a, F4b)

Lanțul păstrat: **bon** (atașamentul: `sha256` verificat de server, calea pe conținut → urcarea e idempotentă fără `upsert`, nu există „înlocuire”) → **autor**
(`autor_cheie` + `autor_afisat`) → **oră** (`ts` cu fus, `ora_ambigua` / `ts_alternativ`) → **grup** (`grup_cheie`) → **arhive** (toate arhivele înregistrate care
au adus mesajul, cu `sha256_zip`, `sha256_txt`, `sha256_manifest`, cine a urcat, când) → **confirmare** (`wa_propuneri.confirmat_de/la`, `atasament_id` = dovada
exact confirmată, verificată că aparține mesajului; `wa_actiuni`). Textul brut al mesajului, cu toate versiunile, se păstrează întreg. Varianta originală primită
se păstrează; derivata folosită de OCR (recomprimată) e separată și legată de același mesaj. Retenția arhivelor zip întregi = decizie owner (§5).

### 3.12 Paginare și citiri (L23)

Toate listele care pot depăși 1 000 de rânduri se citesc cu `paginareKeyset` (există în `src/hrDeciziiUtil.js`): cursor stabil = `id` crescător (`ORDER BY id`,
`.gt('id', ultim)`), pagini de 1 000 **până la pagina goală** (nu `length < pageSize`), filtrele pe server înaintea limitei, `.in()` pe bucăți de ≤ 200 valori, orice
eroare oprește analiza cu mesaj (nu „0 duplicate”). **Control de completitudine**: numărul de rânduri citite se compară cu `count: 'exact'` pe aceleași filtre, luat
imediat după citire; diferit = „s-au schimbat date în timpul analizei” → ecranul recitește (nu aplică pe o listă incompletă). Rândurile inserate concurent după
cursor nu sunt o problemă de corectitudine: aplicarea se face oricum pe server, pe starea de atunci (§3.7).

### 3.13 Locul sursei automate Rompetrol (F7)

Importul rămâne manual azi. Pentru o sursă automată viitoare: `logistica_importuri_rompetrol` primește `sursa` (`fill_go_excel` / `api` / `mail`), iar fiecare
tranzacție o **referință a furnizorului** (`tranzactie_ref`: numărul tranzacției / bonului din portal, dacă exportul îl conține — de verificat pe un export real,
§1 pct. 7; UNIQUE pe `logistica_alimentari` unde nu e NULL). Fără referință, amprenta `sha256(card | tranzactie_la | litri | stație)` e doar **indiciu de dublură**
arătat omului la import, nu identitate: o corecție a litrilor nu creează tăcut a doua alimentare și două tranzacții identice nu se contopesc fără decizie umană.
Potrivirea (§3.6) citește doar `active_id`, `tranzactie_la`, `cantitate_litri` — indiferent de sursă. Orice automatizare nouă primește fișa de securitate din
registrul automatizărilor (conținut extern citit, ce scrie, identitate, cine o pornește).

## 4. Feliile, în ordinea riscului

Fiecare felie = un branch, un PR draft, review Jakarinos până la GO; migrările NEAPLICATE, cu revenire testată apply → rollback → re-apply (PGlite local, clonă la
chat), postcondiții și amprentă pe lista exactă de obiecte (L14, L15). Cod de ecran și logică: `vitest`; edge: `deno test`. **Contract de tranziție** (coloana
„între timp”): ce consumatori vechi continuă să funcționeze până la felia următoare.

| Felia | Scop | Atinge | Probe | Între timp |
|---|---|---|---|---|
| **F0** OCR doar propunere | P1-5 (+ CAS pe scrierile OCR) | `supabase/functions/wa-ocr-propuneri/` (slug nou), stub 410 pe `detect_plate_orphan_msgs`, `ImportWhatsAppModal.jsx`, `src/lib/ocrOrfaniPropuneri.js`, CI | Deno 46 (bază falsă cu CAS real), vitest, build — **PR #1290** (r3 în review) | propunerile stau pe tabelul vechi (`ambig` + `alimentare_id`), vizibile în import, până la F4c |
| **F1** drepturi aliniate | P1-7 | migrare: `fn_logistica_import_motorina_drept`; **rescrierea** politicilor existente (Storage + cele două tabele vechi) pe predicat, aceleași operații / prefixe; `acces.ts` (nivelul), `Logistica.jsx` (butonul prin RPC) | PGlite: predicat × (owner, admin modul, editor modul, rol fără modul, viewer); politicile deparsate înainte / după = aceleași operații, qual nou; **mutant**: politica veche lăsată în plus → testul de OR o prinde; Deno pe poartă; **cere citirea producției (§1)** | uploaderul de azi funcționează pentru cei cu predicatul |
| **F2** parser + contract | P1-1, P2-8 (ecran) | `src/lib/whatsappArhiva.js` (pur), `ImportWhatsAppModal.jsx` (blocuri nerecunoscute, alegerea `.txt`, ordinea zi/lună cu eșantion, `ora_ambigua`, paginare cu control) | vitest: fiecare format pozitiv + negativ, calendar, antet nerecunoscut cu LRM / spațiu, bloc după antet respins, evenimente vs mesaje, `<Media omitted>` în corp, ora duplicată 03:00–04:00 în ziua schimbării, manifest ↔ txt (fiecare regulă cu un caz de refuz) | fără BD |
| **F3a** registru (infrastructură) | P1-2, P2-9, P1-6 (parțial) | migrare: `wa_grupuri`, `wa_arhive`, `wa_mesaje`, `wa_mesaje_versiuni`, `wa_mesaje_arhive`, `wa_atasamente`, `wa_linii_nerecunoscute`, `wa_autori`, `wa_actiuni`, `fn_wa_arhiva_inregistreaza` (fără efectele pe propuneri), edge `wa-atasament-urca`; **niciun consumator** | PGlite: idempotență (aceeași cheie, alt hash), unicități, regula „același mesaj” (toate cele 4 ramuri, inclusiv „nou sigur” fără suprapunere), îmbogățire A→B, A→A = refuz, refuzul la manifest neconcordant, RLS ca non-owner (SELECT da, scriere nu), `lock_timeout`; Deno pe edge (sha verificat); **concurență**: două înregistrări ale aceluiași mesaj (id) din arhive diferite = una nou, una îmbogățire | importul scrie ca azi |
| **F3b** reconciliere | P1-2 | ecranul de reconciliere (`de_reconciliat`, perechile cu istoricul), `fn_wa_reconciliere_decide` | PGlite: contopire / separare, CAS pe versiuni; vitest ecran | — |
| **F4a** timpul tranzacției + potrivirea v2 + schema propunerilor | P1-3 | migrare: `tranzactie_la`, `dovada_schimbata`, `wa_parametri`, `wa_propuneri` (tabel + unicități, fără RPC), `fn_wa_alimentare_amprenta`, `fn_wa_candidati` / `fn_wa_clasa`; `ImportRompetrolModal` scrie `tranzactie_la`; `src/lib/whatsappPotrivire.js` (pur) | vitest + PGlite pe **același tabel de cazuri** (paritate L19): clasele A–D, ambiguitatea în ambele sensuri, 500 L vs 50 L, `ora_ambigua`, candidat deja propus | — |
| **F4b** propuneri + confirmare | P1-4, P1-5 (atașarea), P3-11 | migrare: `fn_wa_propuneri_scrie/confirma/respinge`, `fn_wa_mesaj_schimbat` (+ efectele în `fn_wa_arhiva_inregistreaza`); `ImportWhatsAppModal`: înregistrează arhiva prin RPC **și** scrie hash-urile în tabelul vechi (dublu, pentru dedup-ul vechi), propunerile prin RPC (nu mai face `UPDATE` direct); `ConfirmareAITab` listează propunerile (clasa C cu alegerea țintei și a atașamentului), confirmă / respinge prin RPC | PGlite: ordinea lock-urilor, cheia de intenție (același hash = memorat; alt hash = refuz), `SURSA_SCHIMBATA` persistat (mesaj editat / atașament schimbat / alimentare schimbată) **fără** scriere pe alimentare, `CONFLICT` / `ATASAMENT_STRAIN` = excepție fără urmă (mutant: scriere înaintea verificării), unicitățile parțiale, versiunile capturate după schimbarea stării; **două sesiuni reale** pe clonă: confirmare concurentă (una reușește, una `CONFLICT`), scriere de propuneri vs respingere (fără deadlock), import cu `sters` vs confirmare (una din ele expiră / `dovada_schimbata`) | OCR F0 propune încă pe tabelul vechi |
| **F4c** OCR → propuneri pe calea de server | P1-5, P1-6 | `wa-ocr-propuneri/handler.ts` citește versiunile înaintea AI și cheamă `fn_wa_propuneri_scrie_ocr` (service_role + `p_uid`); migrare: RPC-ul cu REVOKE de la `authenticated` | Deno: utilizator fără drept = refuz înaintea costului; sursa schimbată între citire și scriere = propunere refuzată; PGlite: `authenticated` nu poate executa RPC-ul | — |
| **F3c** importul doar în registru | P1-6 (dedup) | `ImportWhatsAppModal` nu mai scrie în tabelul vechi (dedup = registrul) | vitest; probă pe clonă cu arhive reale anonimizate | tabelul vechi = istoric |
| **F5** reluare + reimport | P1-6 | `fn_wa_mesaje_reia`, buton „Reia nealocatele”, marcarea `nou` la import Rompetrol | PGlite + vitest: stări și tranziții, A→A/A→B/B→A fără a doua alocare | — |
| **F6** OCR durabil | P2-10, P2-8 (edge) | revendicare cu expirare, rezervare de cost, limită octeți, chei | Deno: două apeluri paralele nu procesează același mesaj; timeout = cost necunoscut, fără retry | — |
| **F7** sursa automată Rompetrol (loc) | — | `sursa`, `tranzactie_ref` (UNIQUE), indiciul de dublură, documentul de interfață | PGlite: aceeași referință pe două căi = refuz; vitest: indiciul | — |
| **F8** curățenie | — | retragerea operațiilor Storage pe prefixele vechi, a căii `orphan/`, a stub-ului, raportul obiectelor neînregistrate | PGlite: revenire | după paralel |

## 5. Decizii pentru owner (fiecare cu recomandare)

1. **Toleranțele potrivirii**: T = 360 min pe timestamp (altfel aceeași zi ± 1, fără atașare automată), litri = max(2 L, 3 %). *Recomandare: da, ca valori de
   pornire; sunt ipoteze de calibrat în paralel (§6), cu istoric în `wa_parametri`.*
2. **Atașarea automată** pentru clasa A: da / nu. *Recomandare: nu în paralel (totul propunere); apoi da, doar dacă paralelul a acoperit **toate** cazurile din §6
   pe cel puțin două săptămâni cu mesaje din fiecare grup și a dat 0 atașări greșite — volumul și acoperirea se raportează, nu se presupun; „0 erori” singur nu
   ajunge.*
3. **Dreptul de import și confirmare**: owner sau modulul Logistică la nivel `admin` (fără rol); conturile care pierd accesul la F1 sunt listate din inventar și
   primesc nivelul doar prin acordul explicit al owner-ului. *Recomandare: da.*
4. **Retenția arhivelor zip** întregi: cât timp alimentările legate sunt în perioada de păstrare a documentelor justificative (regulă contabilă, de confirmat cu
   contabilitatea), nu o cifră a acestui document. *Recomandare: zip-ul întreg se păstrează; termenul îl dă contabilitatea.*
5. **Autoritatea manifestului**: pentru arhivele asistentului, manifestul e sursa, `.txt` e control, orice neconcordanță = arhivă refuzată. *Recomandare: da.*
6. **Mesaj editat sau șters după confirmare** (identic): alocarea rămâne, alimentarea primește `dovada_schimbata` (`editat` / `sters`), omul decide (păstrează /
   reface). *Recomandare: da; fără anulare automată a alocărilor.*
7. **Mai multe bonuri pe același mesaj**: omul alege atașamentul exact confirmat pentru fiecare alimentare; același mesaj poate ajunge pe mai multe alimentări, câte
   un atașament fiecare (unicitatea e pe mesaj + atașament). *Recomandare: da.*
8. **Istoricul**: linie de tăiere la prima arhivă a asistentului (pe grup); suprapunerea se reconciliază doar de om, inclusiv în bloc pe perechi identice.
   *Recomandare: da.*
9. **Autorii**: legătura autor → angajat, de un om, opțional, fără număr de telefon stocat. *Recomandare: da.*

## 6. Rularea în paralel (două săptămâni, din recomandările auditului)

- câte o arhivă pe grup, același interval explicit, suprapunere controlată peste ziua precedentă; generatorul în format fix și fus `Europe/Bucharest`;
- comparația se face **în analiză** pe același instantaneu de alimentări (nu două importuri aplicate succesiv);
- inventar independent pe grup / zi: mesaje, atașamente, autori stabili, ore, texte, evenimente editate / șterse; fiecare diferență explicată, zero pierderi
  neexplicate;
- cazuri **obligatoriu acoperite** înainte de orice automatizare (fiecare bifat cu exemplul lui): aceeași mașină de două ori pe zi, poze fără text, mesaje
  întârziate, autori redenumiți, trecerea peste miezul nopții, ora duplicată de toamnă (03:00–04:00), atașamente lipsă, bonuri recomprimate (lizibilitate), mesaj
  editat, mesaj șters, două mesaje pentru aceeași tranzacție, un mesaj cu două bonuri pentru două alimentări, o tranzacție încă neimportată la momentul mesajului;
- reimport A→A, A→B, B→A + timeout + concurență **în mediu de test**: zero alocări / cesiuni suplimentare, zero suprascrieri de dovezi sau decizii manuale.

## 7. Lecțiile de review (L01–L25) în specificație

L01 lock-urile înaintea verificărilor, în aceeași ordine în toate RPC-urile, cu `lock_timeout` și plafon de lot (§3.7). L02 alocare + dovadă + stare mesaj
într-un singur RPC; refuzurile fără urmă = excepție; `SURSA_SCHIMBATA` = singurul rezultat negativ persistat, înaintea oricărei scrieri pe alimentare. L03
confirmarea verifică `mesaj_versiune`, `atasament_versiune`, `alimentare_amprenta`; OCR-ul citește versiunile înaintea apelului; `versiune_detector`. L04 cheia de
intenție revendicată întâi, `payload_hash`, rezultat memorat. L05 5xx / timeout / `55P03` = necunoscut, recitire, aceeași cheie. L06 ordinea unică advisory →
alimentări → mesaje → atașamente → propuneri → acțiuni; FK-urile pe rânduri deja blocate; trigger-ele existente inventariate. L07 fără drepturi de scriere directă
pe `wa_*`, unicități parțiale, FK RESTRICT, atașamentul verificat că aparține mesajului. L08 `auth.uid()`; calea OCR = RPC doar pentru `service_role` cu
utilizatorul verificat explicit. L09 modulul exact `logistica` + nivel, pe fiecare id atins. L10 fără secrete noi; identificatorii WhatsApp doar ca hash. L11
scorul pe componente; amprenta de conținut e indiciu, nu dovadă de identitate. L12 completitudinea arhivei cu numitor determinist + manifest; blocurile
nerecunoscute; nimic nu dispare tacit. L13 formate ancorate, pozitive + negative; manifestul validat cu refuz. L14 migrări într-o tranzacție, preflight pe date,
revenire testată. L15 amprentă pe lista exactă de obiecte (allow-list) înainte / după, inventar extins (§1). L16 unicitatea doar pe cheia canonică reală
`(grup, wa_mesaj_id)` și `(arhiva, nr_linie)`; propunere vie pe alimentare și pe (mesaj, atașament); `tranzactie_ref`. L17 `timestamptz` în `Europe/Bucharest`;
ora duplicată 03:00–04:00 marcată cu ambele variante. L18 eroare ≠ gol; stări distincte. L19 un predicat de drept, care înlocuiește politicile vechi; potrivirea
= JS + SQL cu test de paritate. L20 gărzile noi testate și pe căile legitime (respingere, reluare, mesaj editat / șters, contopire, „nou sigur”). L21 răspunsul
OCR validat pe schemă. L22 rezervare de cost înaintea apelului; timeout = cost necunoscut. L23 keyset cu control de completitudine; `.in()` pe bucăți. L24 token de
generație în ecrane; modalul nu se închide din callback. L25 expected din surse independente, RLS ca non-owner, două sesiuni reale la concurență (inclusiv import
vs confirmare), fixturi cu FK / CHECK reale.
