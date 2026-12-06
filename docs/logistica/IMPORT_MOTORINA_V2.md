# Import motorină v2 — arhivele WhatsApp ale grupurilor de raportare + tranzacțiile Rompetrol: modelul țintă și feliile reparării

Data: 06.12.2026 (r4, după review-urile de proiectare Jakarinos r1–r3) · Stare: **specificație (doar document)**; decizia owner-ului din 06.12.2026: (A) această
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

Ce propunem: **(1)** identitatea mesajului vine din grup + identificatorul WhatsApp (arhiva asistentului îl are); exporturile de pe telefon sunt recunoscute între ele
**pe poziție în același minut** (două mesaje identice rămân două), iar întâlnirea telefon ↔ asistent o decide un om, doar în tranziție; **(2)** un contract explicit
al formatului, cu liniile nerecunoscute raportate, nu lipite, cu arhiva refuzată când manifestul nu se potrivește cu conținutul și cu un capitol de **modificări**
(editări / ștergeri ale mesajelor mai vechi) livrat de asistent; **(3)** potrivirea cere vehicul + **litri** + **oră** în toleranțe aprobate de owner, iar orice
ambiguitate — în ambele sensuri — merge la om; **(4)** tot ce se scrie legat (alocare + dovadă + stare) se scrie **o dată, pe server**, legat de **exact** dovada
propusă (mesaj, poză, alimentare, cu versiunile lor); o sursă schimbată **expiră** propunerea în loc să atașeze; **(5)** OCR-ul doar **propune**, pe o cale de server
separată de ce poate scrie un client; **(6)** mesajele se **îmbogățesc** la reimport (poză sosită ulterior, editare, ștergere), un mesaj cu mai multe bonuri poate
dovedi mai multe alimentări, iar nealocatele se **reiau** când apare tranzacția; **(7)** un singur predicat de drept înlocuiește politicile de azi, iar tabelele noi
nu se pot scrie decât prin funcțiile serverului; **(8)** lanțul dovezii bon → autor → oră → grup → arhivă e păstrat cu amprente; **(9)** toate citirile sunt paginate
complet, cu control de completitudine; **(10)** arhivele mari se încarcă în loturi, dar intră în joc doar când sunt **finalizate** complet.

Ordinea: F0 (OCR doar propunere, cod, PR deschis), F1 (drepturi), F2 (parser + contract, fără BD), F3a (registrul arhivelor și mesajelor — infrastructură),
F4a (timpul tranzacției + potrivirea v2 + schema propunerilor), F3b (reconcilierea și adoptarea istoricului), F4b (propuneri + confirmare + ecran; importul scrie
dublu), F4c (OCR pe calea de server), F3c (importul doar în registru), F5 (reluare), F6 (OCR durabil), F7 (locul sursei automate Rompetrol), F8 (curățenie).
Deciziile care îi revin owner-ului sunt în §5.

## 1. Ce există azi (inventar din repo)

| Piesă | Unde | Ce face azi |
|---|---|---|
| Ecranul de import | `src/ImportWhatsAppModal.jsx` | citește un `.zip` exportat din WhatsApp (ultimul `.txt` din arhivă), parsează mesajele (Android `M/D/YY, H:MM - Autor: text`; iOS `[ZZ.LL.AAAA, HH:MM:SS] Autor: text`), detectează șantier / vehicul / litri / subcontractor din text, potrivește cu `v_alimentari_fara_santier` (Rompetrol, același vehicul, ±96 h, fără litri), aplică: `UPDATE logistica_alimentari` pe id, urcă poza (`upsert: true`), jurnal `whatsapp_imports_log`, hash-uri în `whatsapp_messages_processed` |
| Potrivirea | `src/lib/logisticaPrB.js` (`matchWhatsAppUnic`) | perechi (alimentare, mesaj) pe vehicul + șantier detectat + ±96 h, rezervate în ordinea distanței; `autoConfirm` pe format strict + scor ≥ 0,95 |
| OCR-ul orfanilor | **după F0**: `supabase/functions/wa-ocr-propuneri/` (fost `detect_plate_orphan_msgs`, care rămâne stub 410; poarta în `acces.ts`; publicat cu `verify_jwt=false`, poarta reală e în cod) | plăcuța din poză (Haiku), vehicul, alimentare candidată; **doar propunere pe mesaj** (`status = 'ambig'` + `alimentare_id` = candidata, în tabelul vechi), cu sonda de versiune din ecran |
| Confirmarea umană | `src/ConfirmareAITab.jsx` | listează alimentările cu `sursa_alocare_santier IN ('whatsapp_external_pending','plate_ai_orphan')`; confirmă / respinge prin `UPDATE` direct pe id (fără CAS) |
| Importul Rompetrol | `src/ImportRompetrolModal.jsx` | Excel din portalul Fill&Go (manual); scrie `data_alimentare` ca **dată** (ora se parsează doar pentru potrivirea cu QR, nu se stochează); jurnal `logistica_importuri_rompetrol` |
| Alocarea manuală | `src/alimentariAlocare.js` | **modelul bun existent**: citiri pe chei (`paginareKeyset`), `UPDATE … .eq('id').is('site_id', null).select('id')` = CAS, 0 rânduri = conflict |
| Bucket | `whatsapp-motorina-bonuri` | politici (din snapshotul de test `supabase/tests/izometrie_e3_schelet_baseline.sql`, **nu dovedesc producția**): SELECT / INSERT / UPDATE **permisive** pentru owner sau rol `admin_logistica`, DELETE doar owner; fără verificarea modulului, fără restricție pe cale |

Tabelele WhatsApp **nu au definiția în migrări** (sunt create înaintea repo-ului de migrări). Din cod știm doar:

- `whatsapp_messages_processed`: `id`, `msg_hash` (UNIQUE — `onConflict: 'msg_hash'`), `msg_dt`, `autor` (numele afișat), `caption_preview` (≤ 200 caractere),
  `status` (CHECK; valori scrise azi: `matched`, `ambig`, `no_match`, `skipped`, `pending_plate_detection`), `photo_path`, `alimentare_id` (FK →
  `logistica_alimentari`), `plate_detected`, `detection_confidence`, `import_log_id`. **Nu are grupul** și nu are textul complet. **Semantica `alimentare_id` nu e
  uniformă**: `matched` + `alimentare_id` = alocare aplicată (ecranul a scris și pe alimentare); `ambig` + `alimentare_id` (din F0) = **doar propunere**, alimentarea
  neatinsă.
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
   **și pe coloane**, privilegii pe secvențe, proprietar, trigger-e și dependențele tranzitive ale funcțiilor lor;
2. `logistica_alimentari`: politicile RLS reale, trigger-ele (tot lanțul: ce scriu, ce tabele ating), FK-urile care o referă (și cu CASCADE), GRANT-uri pe
   coloane, dacă există coloană de timp al tranzacției (`tranzactie_la` / `ora_alimentare` — în migrări nu există), proprietar;
3. bucket-ul `whatsapp-motorina-bonuri`: politicile reale din `storage.objects` (deparsate, cu PERMISSIVE / RESTRICTIVE), configurația (MIME, mărime, public /
   privat), numărul de obiecte pe prefix (`orphan/`, `AAAA-LL/`);
4. definițiile `v_alimentari_fara_santier` și `v_whatsapp_analytics` (+ `security_invoker`, proprietar, ce tabele ating);
5. helperii de drept pe Logistică (`fn_logistica_poate_scrie` / `fn_logistica_poate_sterge` din designul LOT C D1): există? corpul, atributele, ACL;
6. numărătoare: rânduri pe status în `whatsapp_messages_processed`, câte au `alimentare_id` pe fiecare status, câte au `photo_path` sub `orphan/`, **intervalul
   acoperit** (`min/max msg_dt`) — devine `istoric_pana_la` (§3.2); alimentări Rompetrol fără șantier; alimentări cu `whatsapp_poza_path` dar fără mesaj
   corespunzător; conturile cu rol `admin_logistica` și nivelul lor pe modulul `logistica` (cine ar pierde accesul la F1);
7. un export Fill&Go real (anonimizat): există o coloană de referință a tranzacției / bonului? (§3.13);
8. de la cel care scrie asistentul: biblioteca folosită poate livra **evenimentele de editare / ștergere** ale mesajelor mai vechi decât intervalul arhivei? (§3.3,
   capitolul `modificari`).

## 2. Constatările auditului → unde se rezolvă

| # | Constatare (06.12.2026) | Rezolvare | Felia |
|---|---|---|---|
| P1-1 | parser: formate de dată / oră, validare calendaristică, linii nerecunoscute lipite la mesajul anterior, evenimente de sistem netratate | contract de format (§3.3) cu bloc de linii nerecunoscute, evenimente = antete fără autor, manifest validat (inclusiv `modificari`), arhiva refuzată la neconcordanțe, ora duplicată de toamnă marcată | F2 |
| P1-2 | identitatea mesajului = nume afișat + minut + 50 caractere | identitate (grup, id WhatsApp); exporturile de telefon recunoscute între ele pe poziție în minut; întâlnirea telefon ↔ asistent și istoricul vechi decise de om | F3a, F3b |
| P1-3 | potrivirea Rompetrol fără litri / oră; preconfirmare pe euristică | potrivire pe vehicul + litri + timp cu toleranțe aprobate; ambiguitatea în ambele sensuri → om; revalidare pe server | F4a, F4b (+ `tranzactie_la`) |
| P1-4 | `UPDATE` fără CAS, scrieri neatomice, 0 rânduri = succes | un RPC per intenție; confirmarea legată de **exact** sursele propunerii (mesaj + versiunea textului, atașament + versiunea lui, alimentare + amprenta); refuzurile fără urmă = excepție; `SURSA_SCHIMBATA` persistat înaintea oricărei scrieri | F4b |
| P1-5 | OCR-ul suprascrie poza / decizia manuală, mai multe bonuri pe o alimentare | doar propunere (F0, gata); atașare doar prin RPC-ul de confirmare; propunerile OCR doar pe calea de server, cu sursele citite înaintea OCR-ului | F0, F4b, F4c |
| P1-6 | `ambig` / `no_match` excluse definitiv la reimport; poză absentă = pierdută | stări explicite, îmbogățire la reimport (poză, editare, ștergere, inclusiv pentru mesaje vechi prin `modificari`), reluare | F3a, F5 |
| P1-7 | drepturi diferite UI / edge / Storage; nivelul de acces necitit în edge | un predicat care **înlocuiește** politicile vechi; tabelele noi fără scriere directă; urcarea pozelor prin server | F1, F3a |
| P2-8 | citiri fără paginare completă, `.in()` uriaș, eroare ignorată | `paginareKeyset` cu control de completitudine (§3.12) | F2 (ecran), F6 (edge) |
| P2-9 | lanțul bon–autor–oră incomplet (grup, arhivă, text brut, `import_log_id`) | registrul arhivelor + mesajelor, fiecare arhivă care a adus mesajul, atașamentul exact confirmat (§3.11) | F3a, F4b |
| P2-10 | OCR fără revendicare, buget, schemă completă | revendicare cu expirare, rezervare de cost, schemă (parțial în F0) | F6 |
| P3-11 | indicatori UI care sugerează dovadă completă | etichete derivate din starea reală (propus / confirmat / dovadă lipsă / sursă schimbată) | F4b |

## 3. Modelul țintă

### 3.1 Sursele

1. **Arhiva WhatsApp** a unui grup de raportare (câte unul pe lot + grupul Rompetrol). Două origini: (a) exportul de pe telefon (azi), fără identificatori;
   (b) **arhiva asistentului firmei**, zilnic, câte una pe grup, cu interval explicit și suprapunere peste ziua precedentă. Formatul `.txt` rămâne cel al
   exportului WhatsApp (citibil de om), iar asistentul adaugă un **manifest** (§3.3) cu identificatorii pe care exportul nu-i are **și** cu modificările
   (editări / ștergeri) ale mesajelor mai vechi, apărute de la arhiva precedentă. **Autoritatea**: pentru arhivele asistentului manifestul e sursa; `.txt` e control
   (decizie owner, §5). După **linia de tăiere** (prima arhivă a asistentului pe un grup), exporturile de pe telefon pentru acel grup sunt excepție și intră prin
   reconciliere (§3.2).
2. **Tranzacțiile Rompetrol**: azi din Excelul portalului Fill&Go, manual. O sursă automată (API / raport pe mail) se discută separat; specificația nu depinde
   de ea, dar îi lasă locul (§3.13).

### 3.2 Identitatea mesajului

- **Identitatea tare**: `(grup_cheie, wa_mesaj_id)` — identificatorul mesajului dat de WhatsApp, prezent în manifestul asistentului. Stabilă la schimbarea agendei,
  a numelui afișat, a recomprimării pozei, a editării textului. `UNIQUE (grup_cheie, wa_mesaj_id)`.
- **Mesajele fără id** (exporturi de pe telefon): identitatea rândului e `(arhiva_id, nr_linie)` din **prima** arhivă care l-a adus. Amprenta de conținut
  `sha256(grup_cheie | ts_local la minut | text_norm complet | nr_atasamente)` e **doar un indiciu** (index ne-unic, `amprenta_coliziune` când două rânduri o
  împart), niciodată criteriu de contopire între mesaje distincte.
- **Recunoașterea între două exporturi de telefon ale aceluiași grup** (r3 P1-1: exportul A, apoi B cu interval extins, zip diferit): pentru fiecare **minut local**
  din intervalul suprapus, mesajele din B se pun în corespondență **pe poziție** cu rândurile fără id deja înregistrate din același grup și minut: ordonate după
  linie, al k-lea mesaj cu amprenta X din B = al k-lea rând cu amprenta X din registru → **același rând** (se leagă arhiva B, nimic nou); două mesaje identice din A
  rămân două rânduri și se regăsesc amândouă în B. Mesajele din B **în plus** față de registru (al (n+1)-lea cu aceeași amprentă, sau amprentă nouă în minutul
  suprapus) → `nou` dacă minutul nu era deloc în registru (fereastra lui A nu îl acoperea), altfel `de_reconciliat` (omul vede perechea / lipsa perechii). Un
  rând din registru fără pereche în B rămâne neatins (B poate fi un export parțial).
- **Regula la înregistrare** (`fn_wa_arhiva_mesaje`), pentru fiecare mesaj:
  1. are `wa_mesaj_id` și există rândul cu același `(grup, wa_mesaj_id)` → **același** (îmbogățire, §3.9);
  2. are `wa_mesaj_id`, rândul nu există, iar minutul lui local **nu e acoperit** nici de o arhivă fără id a grupului din registru, nici de intervalul istoricului
     vechi (`wa_grupuri.istoric_pana_la`, §1 pct. 6) → **nou sigur** → `nou` (cazul zilnic, fără om);
  3. are `wa_mesaj_id`, rândul nu există, minutul **e acoperit** de arhive fără id sau de istoric → candidați: rânduri fără id ale grupului din același minut cu
     (text nevid identic **sau** același număr de atașamente) + rânduri din tabelul vechi din același minut cu prefixul de 200 de caractere egal (toate grupurile —
     tabelul vechi nu are grup); zero candidați → `nou`; ≥ 1 → `de_reconciliat` (omul decide, F3b); până atunci nu intră la potrivire;
  4. nu are id (export de telefon): recunoașterea pe poziție de mai sus față de rândurile fără id; apoi, după linia de tăiere, dacă minutul e acoperit de arhive
     cu id → `de_reconciliat` când există rânduri cu id în același minut cu (text nevid identic sau același număr de atașamente), altfel `nou`.
- **Reconcilierea** (`fn_wa_reconciliere_decide`, om): „același” cu un rând din registru → rândul cu id (sau cel mai vechi) absorbe atașamentele și versiunile
  celuilalt; celălalt → `contopit` (`contopit_in`); „același” cu un rând din **tabelul vechi** → `legacy_msg_hash` se scrie pe rândul nou **și**:
  - dacă rândul vechi e `matched` cu `alimentare_id` **și** alimentarea poartă dovada acestui mesaj (`whatsapp_msg_dt` = minutul mesajului **și**
    `sursa_alocare_santier IN ('whatsapp','format_strict')` **și** `site_id IS NOT NULL`) → **adoptarea istoricului** (`fn_wa_istoric_adopta`, F3b): propunere
    `tip = 'istoric'`, `stare = 'confirmat'`, pe acea alimentare, cu `atasament_id` = poza existentă dacă `whatsapp_poza_path` corespunde unui atașament al
    mesajului (altfel NULL, `motiv = 'poza_istorica'`); **nicio scriere pe alimentare**; mesajul → `alocat` (r3 P1-2: nu orice `alimentare_id` înseamnă alocare);
  - dacă rândul vechi e `ambig` cu `alimentare_id` (propunere F0) → propunere `tip = 'istoric'`, `stare = 'propus'`, pe candidata F0, cu sursele capturate acum;
    omul o confirmă sau o respinge prin fluxul normal (F4b);
  - altfel (`no_match`, `ambig` fără alimentare, `skipped`) → doar legătura; mesajul → `nou` (intră la potrivire) sau `cesiune` după statusul vechi;
  - „diferit” → ambele rămân; alimentarea deja alocată istoric are `site_id` și nu e candidată, deci mesajul nou nu o poate „reutiliza”.
- **Autorul**: `autor_cheie = sha256(grup_cheie | identificator WhatsApp al expeditorului)` (din manifest; numărul de telefon nu se stochează) + `autor_afisat`
  (eticheta din arhivă, informativă). Legătura autor_cheie → angajat o face un om (tabel `wa_autori`), opțional; numele afișat **nu participă** la nicio decizie.

### 3.3 Contractul de format al arhivei

**Formatul nativ (telefon)**, acceptat explicit, fiecare linie-antet ancorată `^…$` (L13), după ce se scot de la începutul liniei spațiile și marcajele invizibile
(LRM / RLM / BOM):
- Android (en-US): `M/D/YY, H:MM - Autor: text` și `M/D/YYYY, H:MM AM/PM - Autor: text`;
- Android (ro / 24 h): `DD.MM.YYYY, HH:MM - Autor: text`;
- iOS: `[DD.MM.YYYY, HH:MM:SS] Autor: text`.
Data se validează **calendaristic**. Ordinea zi/lună pentru Android **se declară în ecran**; arhiva e analizată în ambele ordini: ordinea declarată cu o dată
invalidă = arhivă **refuzată** cu lista liniilor; ambele ordini valide și diferite (toate zilele ≤ 12) = `ordine_ambigua`, omul confirmă pe un eșantion afișat.
Fusul: ora din export e ora locală a telefonului; se interpretează ca `Europe/Bucharest`. **Ora duplicată** la trecerea la ora de iarnă: în `Europe/Bucharest` se
repetă intervalul **03:00–04:00** (04:00 EEST → 03:00 EET); un antet fără fus din acel interval, în ziua schimbării, primește `ora_ambigua = true` și **ambele**
timestamp-uri (`ts`, `ts_alternativ`): identitatea nu suferă (data + minutul rămân), potrivirea folosește ambele, clasa nu poate fi A. Manifestul are fus explicit.

**Formatul asistentului** (fix, independent de limba WhatsApp Web): `_chat.txt` în formatul iOS de mai sus **plus** `manifest.json`:

```
{ "versiune": 1, "generator": "asistent", "grup_cheie": "<sha256 al identificatorului grupului>", "grup_nume": "…",
  "interval": { "de_la": "2026-12-01T00:00:00+02:00", "pana_la": "2026-12-02T00:00:00+02:00" },
  "mesaje": [ { "wa_mesaj_id": "…", "autor_cheie": "…", "autor_afisat": "…", "ts": "2026-12-01T07:14:33+02:00", "text": "…",
               "atasamente": [ { "fisier": "…jpg", "sha256": "…", "octeti": 123456, "mime": "image/jpeg" } ],
               "editat_la": null, "sters": false, "citeaza": null } ],
  "modificari": [ { "wa_mesaj_id": "…", "ts": "2026-11-28T09:02:11+02:00", "tip": "editat" | "sters", "la": "2026-12-01T16:40:00+02:00",
                    "text": "…" (doar la editat), "atasamente": [ … ] (doar la editat) } ],
  "evenimente_sistem": 3, "total_linii_txt": 412 }
```
`mesaje` = mesajele cu `ts` **în interval**; `modificari` = evenimentele de editare / ștergere cu `la` în interval, pentru mesaje cu `ts` **oricând** (și înaintea
intervalului — r3 P1-6): un mesaj confirmat luni și șters vineri ajunge în arhiva de vineri prin `modificari`. Dacă biblioteca asistentului nu poate livra aceste
evenimente (§1 pct. 8), capitolul e gol și **limitarea se declară în ecran** („editările / ștergerile de după fereastra zilnică nu sunt detectate”) — nu se
presupune că lipsa lor înseamnă că nu au existat.

**Reguli obligatorii ale manifestului** (încălcarea = arhiva refuzată întreagă, nimic scris; L12/L13): `wa_mesaj_id` unice în `mesaje` și în `modificari`; fiecare
atașament declarat există în arhivă cu exact `sha256` și `octeti`; fiecare fișier imagine din arhivă e declarat de exact un mesaj (sau de o modificare); `ts` din
`mesaje` în interval, `la` din `modificari` în interval; numărul de mesaje din manifest = numărul de antete cu autor din `.txt`, iar textul fiecăruia (normalizat) =
textul din manifest; `total_linii_txt` = liniile fișierului. **Recuperarea după refuz**: nimic nu se urcă și nu se scrie înaintea validării; asistentul regenerează;
motivul (regula + linia / fișierul) e arătat omului.

**Linii nerecunoscute, continuări, evenimente.** După scoaterea marcajelor invizibile: **antet** = se parsează complet; **eveniment de sistem** = forma unui antet
(dată + oră) **fără** segmentul `Autor:` (se numără, se păstrează ca text, nu intră la mesaje); **antet nerecunoscut** = începe ca o dată dar nu se parsează →
deschide un **bloc nerecunoscut** care absoarbe liniile următoare fără antet (nu mesajul anterior) până la următorul antet valid; **continuare** = niciuna dintre
cele de mai sus și mesajul anterior e valid. `<Media omitted>` / „Imagine omisă” **în corpul unui mesaj cu autor** = atașament lipsă din arhivă (`esec_media`), nu
eveniment.

**Completitudine** (L12): `total_linii = antete + continuări + evenimente + linii_nerecunoscute` se verifică identic **și** numărul de mesaje pe zi se compară
cu manifestul (când există); fără manifest, arhiva e `completă = false` câtă vreme există blocuri nerecunoscute nelămurite de un om. Atașamentele menționate se
numără față de fișierele din arhivă; dintre mai multe atașamente ale aceluiași mesaj se păstrează **toate**. Fișierul `.txt` se alege explicit.

### 3.4 Timpul

Totul `timestamptz`, interpretat și afișat în `Europe/Bucharest`. Ferestrele de potrivire se calculează pe timestamp (F0 folosește ziua în fusul României; F4a
trece pe timestamp).

### 3.5 Tabelele noi (migrări NEAPLICATE, revenire în `supabase/revenire/`)

Tabelele vechi (`whatsapp_messages_processed`, `whatsapp_imports_log`) **rămân** (istoric + dedup pe perioada de dinaintea liniei de tăiere); importul scrie în
ele până la F3c (dublu, din F4b). Toate tabelele noi: `ENABLE RLS` + `FORCE`; **`authenticated` are doar SELECT** (politica pe predicatul §3.10); INSERT / UPDATE /
DELETE **nu sunt acordate** clientului — orice scriere trece prin RPC-urile `SECURITY DEFINER` (§3.7). Coloanele de proveniență le scrie RPC-ul din `auth.uid()`.

| Tabel | Rol | Coloane (esențial) | Unicitate / FK |
|---|---|---|---|
| `wa_grupuri` | grupurile de raportare | `cheie`, `nume`, `activ`, `linie_taiere`, `istoric_pana_la` (max `msg_dt` din tabelul vechi la F3a; global, copiat pe fiecare grup) | `cheie` |
| `wa_arhive` | o arhivă importată | `grup_cheie`, `origine` (`telefon` / `asistent`), `stare` (`in_curs` / `finalizata` / `abandonata`), `interval_de_la/pana_la`, `sha256_zip`, `sha256_txt`, `sha256_manifest`, `nume_fisier`, `octeti`, `totaluri_declarate` jsonb (linii, antete, continuări, evenimente, nerecunoscute, atașamente, modificări), `mesaje_total/noi/existente/imbogatite/de_reconciliat`, `completa`, `ordine_data`, `incarcat_de`, `incarcat_la`, `finalizata_la`, `cheie_intentie` | `sha256_zip` **unde `stare = 'finalizata'`** (parțial); `cheie_intentie` |
| `wa_mesaje` | un mesaj | `grup_cheie`, `wa_mesaj_id` (nullable), `arhiva_id` (prima), `nr_linie` (în prima arhivă), `amprenta`, `amprenta_coliziune`, `autor_cheie`, `autor_afisat`, `ts`, `ts_alternativ`, `ora_ambigua`, `text_brut`, `text_norm`, `text_versiune` int (ultima versiune a textului), `stare` (§3.9), `legacy_msg_hash`, `contopit_in`, `sters_de_autor`, `editat_la` | `(grup_cheie, wa_mesaj_id)` unde nu e NULL; `(arhiva_id, nr_linie)`; index `(grup_cheie, amprenta)`, index `(grup_cheie, ts)` |
| `wa_mesaje_versiuni` | istoricul textului | `mesaj_id`, `versiune_text`, `text_brut`, `arhiva_id`, `editat_la` | `(mesaj_id, versiune_text)` |
| `wa_mesaje_arhive` | fiecare arhivă **finalizată** care a adus / atins mesajul | `mesaj_id`, `arhiva_id`, `ce_a_adus` (`nou` / `regasit` / `atasament` / `editare` / `stergere`) | `(mesaj_id, arhiva_id)` |
| `wa_obiecte` | o imagine (octeții), partajabilă între mesaje | `sha256`, `cale_storage` (`mesaje/<grup>/<sha256>.<ext>`), `mime`, `octeti`, `urcat_de/la` | `sha256`; `cale_storage` |
| `wa_atasamente` | legătura mesaj → imagine | `mesaj_id`, `obiect_sha256` (FK → `wa_obiecte`), `fisier_declarat`, `arhiva_id`, `prezent`, `versiune` (+1 la orice schimbare a rândului) | `(mesaj_id, obiect_sha256)` — aceeași imagine în două mesaje = două rânduri, un obiect (r3 P2) |
| `wa_linii_nerecunoscute` | blocurile neînțelese | `arhiva_id`, `nr_linie`, `text`, `lamurit_de/la`, `decizie` | `(arhiva_id, nr_linie)` |
| `wa_propuneri` (schema în F4a) | legătura propusă (mesaj, atașament) → alimentare | `mesaj_id`, `text_versiune` (capturată), `atasament_id` (nullable: mesaj fără poză), `atasament_versiune`, `alimentare_id` (nullable în clasa C), `alimentare_amprenta`, `candidati` jsonb (clasa C: `[{alimentare_id, amprenta}]`), `tip` (`text` / `ocr` / `istoric`), `clasa`, `vehicul_id`, `litri_mesaj`, `delta_minute`, `delta_litri`, `scor` jsonb, `versiune_detector`, `stare` (`propus` / `confirmat` / `respins` / `expirat`), `motiv`, `propus_de`, `confirmat_de/la`, `sursa_schimbata_la`, `versiune` | parțial: `(alimentare_id)` unde `stare IN ('propus','confirmat') AND alimentare_id IS NOT NULL` — **o dovadă pe alimentare**; `(mesaj_id, atasament_id)` unde `stare IN ('propus','confirmat')`, NULLS NOT DISTINCT — **o propunere vie pe dovadă**; FK-uri `ON DELETE RESTRICT` |
| `wa_actiuni` | jurnalul intențiilor | `cheie` uuid, `tip`, `payload_hash`, `rezultat` jsonb, `de`, `la` | `cheie` |
| `wa_autori` | autor_cheie → angajat (opțional) | `autor_cheie`, `employee_id`, `setat_de/la` | `autor_cheie` |
| `wa_parametri` | toleranțele potrivirii, cu istoric | `cheie`, `valoare`, `valabil_de_la`, `setat_de` | `(cheie, valabil_de_la)` |

Pe `logistica_alimentari`: `tranzactie_la timestamptz` (nullable), scrisă de importul Rompetrol; `dovada_schimbata` text (nullable: `editat` / `sters`).
**Amprenta alimentării** (`fn_wa_alimentare_amprenta(id)` = `sha256(active_id | tranzactie_la | data_alimentare | cantitate_litri | site_id | whatsapp_poza_path |
ocr_status)`) e ce verifică confirmarea că alimentarea nu s-a schimbat.

**Dovada = (mesaj, atașament sau niciunul)**, nu mesajul (r3 P1-4): un mesaj cu N poze are până la N dovezi, fiecare cu propunerea ei, fiecare putând ajunge pe altă
alimentare. **Versiunile capturate de o propunere sunt ale surselor ei**, nu ale stării mesajului: `text_versiune` (se schimbă doar la editare), `atasament_versiune`
(se schimbă doar dacă rândul atașamentului se schimbă — ex. devine `prezent`), `alimentare_amprenta`. Confirmarea unei dovezi nu schimbă aceste trei valori pentru
celelalte dovezi ale aceluiași mesaj, deci a doua propunere nu expiră din cauza primei.

### 3.6 Potrivirea (text și OCR)

Candidat pentru o **dovadă** (mesaj + atașament) = alimentare a **aceluiași vehicul**, `site_id IS NULL`, fără dovadă (`whatsapp_poza_path IS NULL`, `ocr_status` nu
e decizie manuală), cu:
- **timp**: `|ts_mesaj − tranzactie_la| ≤ T_min` (parametru; propunere 360 min) când `tranzactie_la` există (cu `ora_ambigua`: oricare dintre `ts` / `ts_alternativ`);
  altfel aceeași zi calendaristică (Europe/Bucharest) ± 1 zi, marcat `timp_doar_zi`;
- **litri**: `|litri_mesaj − cantitate_litri| ≤ max(L_abs, L_rel × cantitate_litri)` (parametri; propunere 2 L și 3 %); mesaj fără litri = `litri_lipsa`; la un
  mesaj cu mai multe poze și un singur număr de litri în text, litrii se consideră `litri_lipsa` pentru fiecare dovadă (nu se știe al cărei poze sunt);
- **șantier**: detectat din text pe aliasurile șantierelor (ca azi); OCR nu dă șantier → omul îl alege la confirmare.

**Ambiguitatea e în ambele sensuri.** Pentru un lot (dovezile analizate acum **plus** toate dovezile `propus` / `ambiguu` vii din același grup și fereastră) se
construiește graful dovadă ↔ alimentare pe regulile de mai sus, **fără** a scoate alimentările cu propuneri vii: **clasa A** doar dacă dovada are exact o alimentare
candidată **și** alimentarea are exact o dovadă candidată **și** timpul e pe timestamp, litrii în toleranță, formatul strict, fără `ora_ambigua`, mesajul cu o
singură poză sau fără poză; **B** = pereche unică în ambele sensuri, dar `timp_doar_zi` / `litri_lipsa` / `ora_ambigua` → propunere; **C** = orice nod cu ≥ 2 muchii,
sau o alimentare care are deja o propunere vie de la altă dovadă → propunere **fără** alimentare, cu lista candidaților (id + amprentă) — omul alege ținta
**dintre ei**; **D** = dovadă fără nicio alimentare candidată → `in_asteptare_tranzactie`. Excluderea unei alimentări pentru că e deja propusă **nu** transformă un C
într-un A. OCR = mereu propunere (niciodată A). Scorul pe componente (L11). Parametrii în `wa_parametri`.

**O singură definiție** (L19): regulile de candidat și clasele = o funcție JS pură (`src/lib/whatsappPotrivire.js`) pentru ecran **și** o funcție SQL
(`fn_wa_candidati(dovada)` / `fn_wa_clasa(...)`) pe care RPC-ul o rulează sub lock; **test de paritate** pe același tabel de cazuri (JSON în repo).

### 3.7 Scrieri atomice pe server (L01–L06)

Toate scrierile trec prin RPC-uri `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE EXECUTE FROM PUBLIC`; identitatea = `auth.uid()` (NULL =
refuz); dreptul = predicatul §3.10, verificat **după** lock (L01). **Două feluri de rezultat negativ**, fixate în contractul fiecărui RPC:
- **refuz fără urmă** = `RAISE EXCEPTION` cu `ERRCODE 'P0001'` și mesaj `WA_REFUZ:<cod>` (drept lipsă, cheie refolosită cu alt hash, `CONFLICT` pe versiunea
  propunerii, `TINTA_STRAINA` / `ATASAMENT_STRAIN`, `ARHIVA_EXISTENTA`, manifest neconcordant, `LOT_PREA_MARE`): anulează **toate** scrierile tranzacției;
- **rezultat negativ persistat** = RPC-ul **nu aruncă**, scrie doar starea negativă durabilă (+ jurnalul) și întoarce `{ ok: false, cod }`: `SURSA_SCHIMBATA` la
  confirmare (propunerea → `expirat`), verificat **înaintea** oricărei scrieri pe `logistica_alimentari`.

**Ordinea lock-urilor, aceeași în toate RPC-urile**: (0) revendicarea cheii de intenție (`INSERT INTO wa_actiuni … ON CONFLICT (cheie) DO NOTHING RETURNING`; fără
rând → `SELECT`: același `payload_hash` → rezultatul memorat, alt hash → `CHEIE_REFOLOSITA`); (1) `pg_advisory_xact_lock(hashtext(grup_cheie))`; (2)
`logistica_alimentari … FOR NO KEY UPDATE ORDER BY id`; (3) `wa_mesaje … FOR UPDATE ORDER BY id`; (4) `wa_atasamente … FOR UPDATE ORDER BY id`; (5) `wa_propuneri …
FOR UPDATE ORDER BY id`; (6) scrieri; (7) `UPDATE wa_actiuni SET rezultat`. `SET LOCAL lock_timeout = '5s'` în fiecare RPC → `55P03` = „ocupat, reia” (nimic
scris). FK-urile iau `FOR KEY SHARE` pe rânduri deja blocate la (2)–(4); trigger-ele existente pe `logistica_alimentari` (§1) se inventariază înainte de F4b.

**Înregistrarea arhivei în loturi, cu finalizare** (r3 P1-5): o arhivă validă poate avea mii de mesaje; atomicitatea e a **arhivei finalizate**, nu a unui apel:
1. `fn_wa_arhiva_deschide(p_cheie, p_arhiva)` — refuz `ARHIVA_EXISTENTA` dacă există o arhivă **finalizată** cu același `sha256_zip`; dacă există una `in_curs` cu
   același `sha256_zip` **a aceluiași utilizator** → **reluare**: întoarce `arhiva_id` + liniile deja înregistrate; altfel creează rândul `in_curs`;
2. `fn_wa_arhiva_mesaje(p_cheie, p_arhiva_id, p_mesaje)` — ≤ 200 mesaje pe apel (`LOT_PREA_MARE` peste), idempotent pe `(arhiva_id, nr_linie)`; aplică regula
   §3.2 pe fiecare; rândurile create / atinse au `arhiva_id` al unei arhive `in_curs` și **nu intră la potrivire** până la finalizare;
3. `fn_wa_arhiva_modificari(p_cheie, p_arhiva_id, p_modificari)` — editările / ștergerile (efectele: `fn_wa_mesaj_schimbat`);
4. `fn_wa_arhiva_finalizeaza(p_cheie, p_arhiva_id)` — verifică totalurile declarate față de ce s-a înregistrat (mesaje = antete, atașamente prezente = declarate,
   modificări = declarate; diferență = refuz `ARHIVA_INCOMPLETA`, arhiva rămâne `in_curs`); scrie `wa_mesaje_arhive`, `finalizata`, și abia acum mesajele ei devin
   vizibile potrivirii. Reluarea după crash = aceiași pași cu aceleași chei; o arhivă `in_curs` mai veche de 24 h fără finalizare apare în ecran ca „de reluat sau
   abandonat” (`abandonata` = decizia omului; rândurile ei de mesaje `nou` create rămân, marcate `arhiva_abandonata`, și le decide omul).

| RPC | Face | Cine o poate executa |
|---|---|---|
| `fn_wa_arhiva_deschide / _mesaje / _modificari / _finalizeaza` | de mai sus | `authenticated` cu predicatul |
| `fn_wa_reconciliere_decide(p_cheie, p_mesaj_nou_id, p_tinta, p_versiuni)` | „același” / „diferit”, cu CAS pe versiuni (§3.2) | `authenticated` cu predicatul |
| `fn_wa_istoric_adopta(p_cheie, p_mesaj_id, p_legacy_msg_hash)` (F3b) | adoptarea unei alocări istorice **fără** scriere pe alimentare (§3.2); verifică dovada pe alimentare (`whatsapp_msg_dt`, `sursa_alocare_santier`, `site_id`) și scrie propunerea `istoric` confirmată | `authenticated` cu predicatul |
| `fn_wa_propuneri_scrie(p_cheie, p_dovezi)` | recalculează pe server graful și clasele sub lock; scrie propunerile (`tip = 'text'`) cu `text_versiune`, `atasament_versiune`, `alimentare_amprenta` capturate **acum**; refuză pe cele a căror alimentare are propunere vie; mesajele trec în `propus` / `ambiguu` / `in_asteptare_tranzactie` (starea mesajului e derivată din dovezile lui, §3.9) | `authenticated` cu predicatul |
| `fn_wa_propuneri_scrie_ocr(p_cheie, p_uid, p_propuneri)` | aceeași scriere, `tip = 'ocr'`; fiecare propunere vine cu `text_versiune` și `atasament_versiune` **citite de edge înaintea apelului AI**; schimbate între timp → acea propunere e refuzată pe element (`SURSA_SCHIMBATA`, nimic scris pentru ea; costul OCR pierdut, acceptat); `p_uid` = utilizatorul verificat de edge și re-verificat aici | **doar `service_role`** |
| `fn_wa_propunere_confirma(p_cheie, p_propunere_id, p_propunere_versiune, p_alimentare_id, p_site_id)` | verifică: propunerea `propus` cu versiunea dată (altfel `CONFLICT`); **ținta**: în clasele A/B `p_alimentare_id = propunere.alimentare_id`, în clasa C `p_alimentare_id ∈ candidati` (altfel `TINTA_STRAINA`) — r3 P1-3; **dovada** e cea a propunerii (`propunere.atasament_id`, nu un parametru; se verifică `wa_atasamente.mesaj_id = propunere.mesaj_id` și `prezent`); apoi sursele: `wa_mesaje.text_versiune = propunere.text_versiune`, `wa_atasamente.versiune = propunere.atasament_versiune`, `fn_wa_alimentare_amprenta(p_alimentare_id)` = amprenta capturată (a țintei, din `alimentare_amprenta` sau din `candidati`) — altfel **rezultat persistat** `SURSA_SCHIMBATA`; **abia apoi** scrie `logistica_alimentari` (site_id, `whatsapp_caption/autor/msg_dt`, `whatsapp_poza_path` = `wa_obiecte.cale_storage` al dovezii, `sursa_alocare_santier = 'whatsapp_v2'`, `ocr_status = 'pending'`, `aloc_santier_de = auth.uid()`, `aloc_santier_la`) doar dacă `site_id IS NULL`, fără poză, fără decizie manuală; propunerea → `confirmat`; celelalte propuneri vii pe aceeași alimentare → `expirat` (`inlocuit`); starea mesajului se rederivă | `authenticated` cu predicatul |
| `fn_wa_propunere_respinge(p_cheie, p_propunere_id, p_versiune, p_motiv)` | propunerea → `respins`; starea mesajului se rederivă | `authenticated` cu predicatul |
| `fn_wa_mesaje_reia(p_cheie, p_mesaj_ids)` | dovezile `in_asteptare_tranzactie` / `ambiguu` / `esec_media` → `nou` | `authenticated` cu predicatul |
| `fn_wa_mesaj_schimbat(p_mesaj_id, p_tip)` (intern, din `_mesaje` / `_modificari`) | la `editat`: `text_versiune` +1 (+ rând în versiuni), propunerile vii → `expirat` (`mesaj_editat`); la `sters`: `sters_de_autor`, propunerile vii → `expirat` (`mesaj_sters`); pentru propunerile **confirmate**: `logistica_alimentari.dovada_schimbata = p_tip`, `wa_propuneri.sursa_schimbata_la` — alocarea **rămâne**, omul decide (§5.6) | intern |

Clientul: cheia de intenție (UUID) se generează **înaintea** primului `await`, se scrie în `localStorage` pe cheie, se refolosește la retry; 5xx / timeout / rețea /
`55P03` = **necunoscut** → recitire sau reapel cu aceeași cheie, nu se regenerează cheia, nu se declară nici succes nici eșec (L05). Ștergerea unei alimentări cu
propunere / alocare confirmată e blocată de FK `RESTRICT`.

### 3.8 OCR-ul orfanilor (edge `wa-ocr-propuneri`)

- **F0 (PR #1290)**: doar propunere pe mesajul din tabelul vechi (`ambig` + `alimentare_id`); nimic pe alimentări; CAS pe mesaj; erori verificate; schema
  răspunsului validată; slug nou (destinație distinctă de v5), ecranul pornește OCR-ul doar după sonda de versiune; `detect_plate_orphan_msgs` = stub 410.
- **F4c**: edge-ul verifică JWT-ul utilizatorului, citește dovada (mesaj `text_versiune`, atașament `versiune`) **înaintea** apelului AI, descarcă poza cu
  `service_role`, cheamă `fn_wa_propuneri_scrie_ocr` cu `service_role` și `p_uid` (L08, excepția declarată); `versiune_detector` în propunere (L03).
- **F6**: revendicare durabilă per dovadă (`ocr_lease_until`, `ocr_lease_token`, CAS — L03), rezervare de cost **înaintea** apelului plătit (`ai_usage_log`:
  `rezervat` → `consumat` / `cost_necunoscut`, fără retry automat la timeout — L22), limită de octeți, răspunsul validat complet, coada pe chei.

### 3.9 Stările, îmbogățirea și reluarea

Starea se ține pe **dovadă** (propunerile ei) și se **derivă** pe mesaj (r3 P1-4): mesajul e `alocat` când toate dovezile lui sunt decise (confirmate, respinse cu
`ignorat`, sau mesajul n-are dovezi deschise) și cel puțin una e confirmată; `propus` / `ambiguu` / `in_asteptare_tranzactie` câtă vreme vreo dovadă e în acea stare;
`alocat_partial` când unele dovezi sunt confirmate și altele încă deschise. Tranzițiile pe dovadă:

```
de_reconciliat (mesaj) ──(om: „diferit”)──► nou        de_reconciliat ──(om: „același”)──► contopit | adoptat (istoric)
nou ──► propus ──► confirmat
 │        └──► ambiguu (respins / clasa C / propunere expirată) ──► propus (omul alege ținta dintre candidați) | ignorat (motiv)
 ├──► in_asteptare_tranzactie (clasa D) ──► nou (fn_wa_mesaje_reia)
 ├──► cesiune (subcontractor, ca azi)
 ├──► esec_media (poză declarată, lipsă din arhivă) ──► nou (când o arhivă nouă aduce poza)
 ├──► fara_continut
 └──► ignorat (decizie umană, cu motiv)
mesaj editat / șters (prin `mesaje` sau `modificari`) ──► propunerile vii ale dovezilor lui expiră; cele confirmate rămân cu dovada_schimbata
```
„**Mesaj cunoscut**” ≠ „**procesare încheiată**”. **Reimportul îmbogățește**: aceeași arhivă (A→A) = `ARHIVA_EXISTENTA` (finalizată) sau reluare (`in_curs`);
export de telefon extins (A→A′) = recunoaștere pe poziție, doar diferențele devin rânduri noi / `de_reconciliat`; asistent peste telefon (A→B) = reconciliere
umană în tranziție, apoi îmbogățire; telefon după linia de tăiere (B→A) = `de_reconciliat` când există rânduri cu id în același minut. Tabelul vechi nu se mai
folosește la dedup după F3c.

### 3.10 Drepturi aliniate (F1)

Un singur predicat în BD, `fn_logistica_import_motorina_drept()` (`sql`, `STABLE`, `SECURITY DEFINER`, EXECUTE doar `authenticated` / `service_role`):
`is_owner` **sau** intrare în `user_module_access` pe modulul exact `logistica` cu `access_level = 'admin'`. Dacă pe producție există deja `fn_logistica_poate_sterge`
cu aceeași regulă, se refolosește. Folosit identic în ecran (`rpc(...)`), edge (`acces.ts` cheamă RPC-ul cu JWT-ul utilizatorului), RLS și Storage.

**Politicile vechi se înlocuiesc, nu se dublează**: F1 **rescrie** (DROP + CREATE, aceeași tranzacție, aceleași nume) fiecare politică existentă pe `storage.objects`
pentru bucket și pe cele două tabele vechi, păstrând **operațiile și prefixele** de azi (uploaderul curent continuă), cu `qual` / `with_check` = predicatul. Conturile
care pierd accesul la F1 sunt listate din inventar (§1 pct. 6) și acordate explicit de owner dacă trebuie (§5.3). Pozele noi (din F3a) **nu se urcă din browser**:
edge `wa-atasament-urca` (JWT + predicat) primește octeții, calculează `sha256`, scrie cu `service_role` la `mesaje/<grup>/<sha256>.<ext>` **doar dacă obiectul nu
există** (altfel îl refolosește — aceeași imagine în două mesaje = un obiect, două legături) și înregistrează `wa_obiecte` + `wa_atasamente` prin RPC; `authenticated`
are pe prefixele noi doar SELECT; DELETE rămâne owner. Obiectele urcate dar neînregistrate (edge-ul a scris, RPC-ul a picat) se găsesc printr-o interogare de
întreținere (obiecte sub `mesaje/` fără rând în `wa_obiecte`, mai vechi de 24 h) și se raportează; reîncercarea e idempotentă. Testat cu utilizator non-owner (L25).

### 3.11 Dovada (F3a, F4b)

Lanțul păstrat: **bon** (obiectul: `sha256` verificat de server, cale pe conținut, partajabil) → **atașament** (legătura cu mesajul, `prezent`, versiune) →
**autor** (`autor_cheie` + `autor_afisat`) → **oră** (`ts` cu fus, `ora_ambigua` / `ts_alternativ`) → **grup** → **arhive** (toate arhivele finalizate care au
adus / atins mesajul) → **confirmare** (`wa_propuneri`: dovada exact confirmată = `(mesaj_id, atasament_id)`, `confirmat_de/la`, `wa_actiuni`). Textul brut al
mesajului, cu toate versiunile, se păstrează întreg. Varianta originală primită se păstrează; derivata folosită de OCR e separată. Retenția zip-urilor: §5.4.

### 3.12 Paginare și citiri (L23)

Toate listele care pot depăși 1 000 de rânduri se citesc cu `paginareKeyset`: cursor stabil = `id` crescător, pagini de 1 000 **până la pagina goală**, filtrele pe
server înaintea limitei, `.in()` pe bucăți de ≤ 200 valori, orice eroare oprește analiza cu mesaj. **Control de completitudine**: numărul citit se compară cu
`count: 'exact'` pe aceleași filtre, luat imediat după citire; diferit = recitire. Aplicarea se face pe server, pe starea de atunci (§3.7).

### 3.13 Locul sursei automate Rompetrol (F7)

Importul rămâne manual azi. Pentru o sursă automată viitoare: `logistica_importuri_rompetrol` primește `sursa` (`fill_go_excel` / `api` / `mail`), iar fiecare
tranzacție o **referință a furnizorului** (`tranzactie_ref`, dacă exportul o conține — §1 pct. 7; UNIQUE pe `logistica_alimentari` unde nu e NULL). Fără referință,
amprenta `sha256(card | tranzactie_la | litri | stație)` e doar **indiciu de dublură** arătat omului, nu identitate. Potrivirea citește doar `active_id`,
`tranzactie_la`, `cantitate_litri`. Orice automatizare nouă primește fișa de securitate din registrul automatizărilor.

## 4. Feliile, în ordinea riscului

Fiecare felie = un branch, un PR draft, review Jakarinos până la GO; migrările NEAPLICATE, cu revenire testată apply → rollback → re-apply (PGlite local, clonă la
chat), postcondiții și amprentă pe lista exactă de obiecte (L14, L15). **Contract de tranziție** (coloana „între timp”).

| Felia | Scop | Atinge | Probe | Între timp |
|---|---|---|---|---|
| **F0** OCR doar propunere | P1-5 | `supabase/functions/wa-ocr-propuneri/` (slug nou), stub 410 pe `detect_plate_orphan_msgs`, `ImportWhatsAppModal.jsx`, `src/lib/ocrOrfaniPropuneri.js`, CI | Deno 46, vitest, build — **PR #1290** (r4 în review) | propunerile stau pe tabelul vechi (`ambig` + `alimentare_id`), vizibile în import, până la F4c; F3b le tratează ca **propuneri**, nu alocări |
| **F1** drepturi aliniate | P1-7 | migrare: predicatul; **rescrierea** politicilor existente (Storage + tabelele vechi); `acces.ts`; `Logistica.jsx` (butonul prin RPC) | PGlite: predicat × roluri / niveluri; politicile deparsate înainte / după = aceleași operații, qual nou; mutant: politica veche lăsată în plus → OR prins; Deno; **cere citirea producției (§1)** | uploaderul de azi funcționează pentru cei cu predicatul |
| **F2** parser + contract | P1-1, P2-8 (ecran) | `src/lib/whatsappArhiva.js` (pur), ecranul (blocuri, `.txt`, ordinea zi/lună, `ora_ambigua`, `modificari`, paginare cu control) | vitest: formate ± , calendar, LRM / spațiu, bloc după antet respins, evenimente, `<Media omitted>`, 03:00–04:00, manifest ↔ txt (fiecare regulă cu un refuz), `modificari` în / în afara intervalului | fără BD |
| **F3a** registru (infrastructură) | P1-2, P2-9, P1-6 (parțial) | migrare: `wa_grupuri` (cu `istoric_pana_la`), `wa_arhive`, `wa_mesaje`, `wa_mesaje_versiuni`, `wa_mesaje_arhive`, `wa_obiecte`, `wa_atasamente`, `wa_linii_nerecunoscute`, `wa_autori`, `wa_actiuni`, RPC-urile `fn_wa_arhiva_*` (deschide / mesaje / modificari / finalizeaza; `fn_wa_mesaj_schimbat` doar cu efectele pe mesaj), edge `wa-atasament-urca`; **niciun consumator** | PGlite: idempotență, reluarea unei arhive `in_curs`, `ARHIVA_INCOMPLETA`, unicități, regula §3.2 (4 ramuri + recunoașterea pe poziție A→A′ cu două mesaje identice), îmbogățire, refuzul manifestului, RLS ca non-owner, `lock_timeout`, același obiect în două mesaje; Deno pe edge; **concurență**: două sesiuni înregistrează același mesaj (id) | importul scrie ca azi |
| **F4a** timpul tranzacției + potrivirea v2 + schema propunerilor | P1-3 | migrare: `tranzactie_la`, `dovada_schimbata`, `wa_parametri`, `wa_propuneri` (tabel + unicități), `fn_wa_alimentare_amprenta`, `fn_wa_candidati` / `fn_wa_clasa`; `ImportRompetrolModal` scrie `tranzactie_la`; `src/lib/whatsappPotrivire.js` | paritate JS/SQL pe același tabel de cazuri: A–D, ambiguitatea în ambele sensuri, 500 L vs 50 L, `ora_ambigua`, mesaj cu două poze (`litri_lipsa`, două dovezi) | — |
| **F3b** reconciliere + adoptarea istoricului | P1-2 | ecranul de reconciliere, `fn_wa_reconciliere_decide`, `fn_wa_istoric_adopta` | PGlite: contopire / separare, adoptarea (dovada pe alimentare verificată; `ambig` F0 → `propus`, nu confirmat), CAS pe versiuni | — |
| **F4b** propuneri + confirmare | P1-4, P1-5, P3-11 | migrare: `fn_wa_propuneri_scrie/confirma/respinge`, efectele complete ale `fn_wa_mesaj_schimbat`; `ImportWhatsAppModal` (registru prin RPC **și** hash-urile în tabelul vechi; propunerile prin RPC); `ConfirmareAITab` (clasa C: ținta dintre candidați) | PGlite: ordinea lock-urilor, cheia de intenție, `SURSA_SCHIMBATA` persistat **fără** scriere pe alimentare, `CONFLICT` / `TINTA_STRAINA` fără urmă (mutant: scriere înaintea verificării), unicitățile, **două dovezi ale aceluiași mesaj confirmate pe două alimentări** (a doua nu expiră), stare derivată; **două sesiuni reale**: confirmare concurentă, scriere vs respingere, `modificari` cu `sters` vs confirmare | OCR F0 propune încă pe tabelul vechi |
| **F4c** OCR → propuneri pe calea de server | P1-5, P1-6 | handler-ul citește versiunile înaintea AI și cheamă `fn_wa_propuneri_scrie_ocr`; migrare: RPC cu REVOKE de la `authenticated` | Deno: fără drept = refuz înaintea costului; sursa schimbată = propunere refuzată; PGlite: `authenticated` nu poate executa | — |
| **F3c** importul doar în registru | P1-6 (dedup) | ecranul nu mai scrie în tabelul vechi | vitest; probă pe clonă cu arhive anonimizate | tabelul vechi = istoric |
| **F5** reluare + reimport | P1-6 | `fn_wa_mesaje_reia`, „Reia nealocatele”, marcarea `nou` la import Rompetrol | PGlite + vitest: tranziții, A→A′/A→B/B→A fără a doua alocare | — |
| **F6** OCR durabil | P2-10, P2-8 | revendicare, rezervare de cost, limită octeți, chei | Deno: paralel fără dublu; timeout = cost necunoscut | — |
| **F7** sursa automată Rompetrol (loc) | — | `sursa`, `tranzactie_ref`, indiciul de dublură, documentul de interfață | PGlite + vitest | — |
| **F8** curățenie | — | operațiile Storage pe prefixele vechi, `orphan/`, stub-ul, obiectele neînregistrate | PGlite: revenire | după paralel |

## 5. Decizii pentru owner (fiecare cu recomandare)

1. **Toleranțele potrivirii**: T = 360 min pe timestamp (altfel aceeași zi ± 1, fără atașare automată), litri = max(2 L, 3 %). *Recomandare: da, ca valori de
   pornire, calibrate în paralel (§6), cu istoric.*
2. **Atașarea automată** pentru clasa A: da / nu. *Recomandare: nu în paralel; apoi da, doar dacă paralelul a acoperit **toate** cazurile din §6 pe cel puțin două
   săptămâni cu mesaje din fiecare grup, cu 0 atașări greșite — volumul și acoperirea se raportează.*
3. **Dreptul de import și confirmare**: owner sau modulul Logistică la nivel `admin`; conturile care pierd accesul la F1 sunt listate și primesc nivelul doar prin
   acordul explicit al owner-ului. *Recomandare: da.*
4. **Retenția arhivelor zip** întregi: cât timp alimentările legate sunt în perioada de păstrare a documentelor justificative (regulă contabilă, de confirmat cu
   contabilitatea). *Recomandare: zip-ul se păstrează; termenul îl dă contabilitatea.*
5. **Autoritatea manifestului** și **capitolul `modificari`**: manifestul e sursa, `.txt` e control, neconcordanță = arhivă refuzată; asistentul livrează editările /
   ștergerile mesajelor vechi, iar dacă nu poate, limitarea se afișează. *Recomandare: da; cerința se transmite celui care scrie asistentul înainte de paralel.*
6. **Mesaj editat sau șters după confirmare** (identic): alocarea rămâne, alimentarea primește `dovada_schimbata`, omul decide. *Recomandare: da.*
7. **Mai multe bonuri pe același mesaj**: fiecare poză e o dovadă cu propunerea ei; același mesaj poate ajunge pe mai multe alimentări, câte un atașament fiecare;
   litrii din text nu se atribuie niciunei poze. *Recomandare: da.*
8. **Istoricul**: linie de tăiere la prima arhivă a asistentului (pe grup); tranziția se reconciliază doar de om, inclusiv în bloc; alocările istorice se adoptă
   doar dacă dovada e pe alimentare; propunerile F0 rămân propuneri. *Recomandare: da.*
9. **Autorii**: legătura autor → angajat, de un om, opțional, fără număr de telefon stocat. *Recomandare: da.*
10. **Arhive abandonate** (`in_curs` > 24 h): omul decide reluare / abandon; mesajele create de ele rămân, marcate. *Recomandare: da.*

## 6. Rularea în paralel (două săptămâni, din recomandările auditului)

- câte o arhivă pe grup, același interval explicit, suprapunere controlată peste ziua precedentă; generatorul în format fix și fus `Europe/Bucharest`, cu
  `modificari`;
- comparația se face **în analiză** pe același instantaneu de alimentări (nu două importuri aplicate succesiv);
- inventar independent pe grup / zi: mesaje, atașamente, autori stabili, ore, texte, evenimente editate / șterse; fiecare diferență explicată, zero pierderi
  neexplicate;
- cazuri **obligatoriu acoperite** înainte de orice automatizare (fiecare bifat cu exemplul lui): aceeași mașină de două ori pe zi, poze fără text, mesaje
  întârziate, autori redenumiți, trecerea peste miezul nopții, ora duplicată de toamnă (03:00–04:00), atașamente lipsă, bonuri recomprimate, aceeași imagine în
  două mesaje, mesaj editat, mesaj șters (inclusiv unul mai vechi decât fereastra arhivei), două mesaje pentru aceeași tranzacție, un mesaj cu două bonuri pentru două
  alimentări, o tranzacție încă neimportată la momentul mesajului, export de telefon reluat cu interval extins, arhivă mare în mai multe loturi cu reluare după
  întrerupere;
- reimport A→A, A→A′, A→B, B→A + timeout + concurență **în mediu de test**: zero alocări / cesiuni suplimentare, zero suprascrieri de dovezi sau decizii manuale.

## 7. Lecțiile de review (L01–L25) în specificație

L01 lock-urile înaintea verificărilor, în aceeași ordine în toate RPC-urile, cu `lock_timeout`; lotul ≤ 200 pe apel, iar atomicitatea arhivei e dată de
finalizare. L02 alocare + dovadă + stare într-un singur RPC; refuzurile fără urmă = excepție; `SURSA_SCHIMBATA` = singurul rezultat negativ persistat, înaintea
oricărei scrieri pe alimentare. L03 confirmarea verifică `text_versiune`, `atasament_versiune`, `alimentare_amprenta` ale **propriei** dovezi și ținte; OCR-ul
citește versiunile înaintea apelului; `versiune_detector`. L04 cheia de intenție revendicată întâi, `payload_hash`, rezultat memorat; înregistrarea idempotentă pe
`(arhiva, linie)`. L05 5xx / timeout / `55P03` = necunoscut, recitire, aceeași cheie; arhiva `in_curs` se reia cu aceleași chei. L06 ordinea unică advisory →
alimentări → mesaje → atașamente → propuneri → acțiuni; FK-urile pe rânduri deja blocate; trigger-ele existente inventariate. L07 fără drepturi de scriere directă
pe `wa_*`, unicități parțiale, FK RESTRICT, ținta și atașamentul legate de propunere (nu parametri liberi). L08 `auth.uid()`; calea OCR = RPC doar pentru
`service_role` cu utilizatorul verificat explicit. L09 modulul exact `logistica` + nivel, pe fiecare id atins. L10 fără secrete noi; identificatorii WhatsApp doar
ca hash. L11 scorul pe componente; amprenta de conținut e indiciu, nu identitate; litrii din text nu se atribuie unei poze. L12 completitudinea arhivei cu numitor
determinist + manifest + finalizare; blocurile nerecunoscute; `modificari` declarate; nimic nu dispare tacit. L13 formate ancorate, pozitive + negative; manifestul
validat cu refuz. L14 migrări într-o tranzacție, preflight pe date, revenire testată. L15 amprentă pe lista exactă de obiecte înainte / după, inventar extins
(§1). L16 unicitatea pe cheile canonice reale: `(grup, wa_mesaj_id)`, `(arhiva, nr_linie)`, obiect pe `sha256`, propunere vie pe alimentare și pe (mesaj,
atașament). L17 `timestamptz` în `Europe/Bucharest`; ora duplicată 03:00–04:00 cu ambele variante. L18 eroare ≠ gol; stări distincte; lipsa `modificari` ≠ „nimic
schimbat”. L19 un predicat de drept, care înlocuiește politicile vechi; potrivirea = JS + SQL cu test de paritate. L20 gărzile noi testate și pe căile legitime
(respingere, reluare, editare / ștergere, contopire, adoptare, „nou sigur”, export reluat, arhivă reluată). L21 răspunsul OCR validat pe schemă. L22 rezervare de
cost înaintea apelului; timeout = cost necunoscut. L23 keyset cu control de completitudine; `.in()` pe bucăți. L24 token de generație în ecrane; modalul nu se
închide din callback. L25 expected din surse independente, RLS ca non-owner, două sesiuni reale la concurență, fixturi cu FK / CHECK reale.
