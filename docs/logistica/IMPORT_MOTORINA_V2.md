# Import motorină v2 — arhivele WhatsApp ale grupurilor de raportare + tranzacțiile Rompetrol: modelul țintă și feliile reparării

Data: 06.12.2026 · Stare: **specificație (doar document)**; decizia owner-ului din 06.12.2026: (A) această specificație, (B) OCR-ul orfanilor devine doar
propunere (PR separat, felia F0 de mai jos). Baza: auditul read-only Jakarinos din 06.12.2026 pe fluxul de azi (7 constatări P1 + P2/P3) și decizia
owner-ului că asistentul firmei (un cont WhatsApp al firmei, membru în grupurile de raportare a motorinei) va produce zilnic arhiva, în formatul
exportului WhatsApp. Nimic de aici nu e aplicat; fiecare felie are PR-ul ei, review Jakarinos și „da”-ul owner-ului la migrări.

Repo-ul e public: documentul nu conține nume de persoane, numere de înmatriculare reale sau prețuri; exemplele folosesc `XX 00 AAA`, `UT123`, „șoferul A”.

## 0. Pe scurt (pentru owner)

Azi, o poză sau un mesaj din grupul de motorină ajunge pe o alimentare Rompetrol printr-un lanț cu șapte puncte slabe: mesajul e identificat după
**numele afișat în agenda telefonului** (se schimbă cu agenda asistentului), parserul **pierde** sau **lipește** mesaje la formate neașteptate, potrivirea
cu tranzacția **ignoră litrii și ora**, scrierile se fac **în mai mulți pași fără verificare** (o alocare făcută între timp poate fi suprascrisă), OCR-ul
pozelor orfane **înlocuia** poza și decizia manuală a alimentării, mesajele nealocate sunt **excluse definitiv** la următorul import, iar drepturile diferă
între ecran, funcția edge și Storage.

Ce propunem: **(1)** identitatea mesajului vine din grup + identificatorul WhatsApp (arhiva asistentului îl are), cu o amprentă de conținut ca rezervă
pentru exporturile de pe telefon; **(2)** un contract explicit al formatului, cu liniile nerecunoscute raportate, nu lipite; **(3)** potrivirea cere vehicul +
**litri** + **oră** în toleranțe aprobate de owner, iar echivalenții merg la om; **(4)** tot ce se scrie legat (alocare + dovadă + stare mesaj) se scrie **o dată,
pe server, cu verificarea stării** (CAS) și cu cheie de intenție; **(5)** OCR-ul doar **propune**; **(6)** mesajele nealocate au stări explicite și se **reiau**
când apare tranzacția; **(7)** un singur predicat de drept, folosit identic în ecran, edge, Storage și RLS; **(8)** lanțul dovezii bon → autor → oră → grup →
arhivă e păstrat cu amprente; **(9)** toate citirile sunt paginate complet.

Ordinea: F0 (OCR doar propunere, cod, gata), F1 (drepturi aliniate), F2 (parser + contract de format, fără BD), F3 (identitate + registru arhive/mesaje),
F4 (potrivire v2 + propuneri + confirmare atomică), F5 (reluarea nealocatelor + reguli de reimport), F6 (OCR: revendicare, buget, schemă, paginare),
F7 (locul sursei automate Rompetrol). Deciziile care îi revin owner-ului sunt în §5.

## 1. Ce există azi (inventar din repo)

| Piesă | Unde | Ce face azi |
|---|---|---|
| Ecranul de import | `src/ImportWhatsAppModal.jsx` | citește un `.zip` exportat din WhatsApp (ultimul `.txt` din arhivă), parsează mesajele (Android `M/D/YY, H:MM - Autor: text`; iOS `[ZZ.LL.AAAA, HH:MM:SS] Autor: text`), detectează șantier / vehicul / litri / subcontractor din text, potrivește cu `v_alimentari_fara_santier` (Rompetrol, același vehicul, ±96 h, fără litri), aplică: `UPDATE logistica_alimentari` pe id, urcă poza, jurnal `whatsapp_imports_log`, hash-uri în `whatsapp_messages_processed` |
| Potrivirea | `src/lib/logisticaPrB.js` (`matchWhatsAppUnic`) | perechi (alimentare, mesaj) pe vehicul + șantier detectat + ±96 h, rezervate în ordinea distanței; `autoConfirm` pe format strict + scor ≥ 0,95 |
| OCR-ul orfanilor | `supabase/functions/detect_plate_orphan_msgs/` (poarta în `acces.ts`, publicat cu `verify_jwt=false`; poarta reală e în cod) | plăcuța din poză (Haiku), vehicul, alimentare; **după F0**: doar propunere pe mesaj |
| Confirmarea umană | `src/ConfirmareAITab.jsx` | listează alimentările cu `sursa_alocare_santier IN ('whatsapp_external_pending','plate_ai_orphan')`; confirmă / respinge prin `UPDATE` direct pe id (fără CAS) |
| Importul Rompetrol | `src/ImportRompetrolModal.jsx` | Excel din portalul Fill&Go (manual); scrie `data_alimentare` ca **dată** (ora se parsează doar pentru potrivirea cu QR, nu se stochează); jurnal `logistica_importuri_rompetrol` |
| Alocarea manuală | `src/alimentariAlocare.js` | **modelul bun existent**: citiri pe chei (`paginareKeyset`), `UPDATE … .eq('id').is('site_id', null).select('id')` = CAS, 0 rânduri = conflict |
| Bucket | `whatsapp-motorina-bonuri` | politici (din snapshotul de test `supabase/tests/izometrie_e3_schelet_baseline.sql`, **nu dovedesc producția**): SELECT / INSERT / UPDATE pentru owner sau rol `admin_logistica`, DELETE doar owner; fără verificarea modulului, fără restricție pe cale; `upsert: true` la urcare |

Tabelele WhatsApp **nu au definiția în migrări** (sunt create înaintea repo-ului de migrări). Din cod știm doar:

- `whatsapp_messages_processed`: `id`, `msg_hash` (UNIQUE — `onConflict: 'msg_hash'`), `msg_dt`, `autor`, `caption_preview` (≤ 200), `status` (CHECK
  `whatsapp_messages_processed_status_check`; valori scrise azi: `matched`, `ambig`, `no_match`, `skipped`, `pending_plate_detection`; `cesiune_subcontractor`
  a fost refuzată de CHECK în 10.2026), `photo_path`, `alimentare_id` (FK → `logistica_alimentari`), `plate_detected`, `detection_confidence`, `import_log_id`
  (FK → `whatsapp_imports_log`, nescris de cod).
- `whatsapp_imports_log`: `uploaded_by`, `uploaded_at`, `filename`, `filesize_bytes`, `total_messages`, `messages_processed`, `alimentari_matched`,
  `alimentari_ambigue`, `alimentari_nematched`, `date_range_start/end`, `status`, `observatii`.
- `logistica_alimentari` (coloanele atinse): `site_id`, `active_id`, `data_alimentare` (dată), `cantitate_litri`, `statie_combustibil`, `card_combustibil`,
  `whatsapp_caption`, `whatsapp_autor`, `whatsapp_msg_dt`, `whatsapp_poza_path`, `sursa_alocare_santier` (valori: `manual`, `whatsapp`, `format_strict`,
  `whatsapp_external_pending/confirmed/rejected`, `plate_ai_orphan`), `ocr_status` (`pending`, `no_poza`, `accepted_manual`, `rejected_manual`, …), `ocr_data`,
  `ocr_validated_at`, `ocr_decided_by/at`, `aloc_santier_de/la`, `qr_status`.
- Vederi: `v_alimentari_fara_santier`, `v_whatsapp_analytics` (definiții necunoscute în repo).

**De citit pe producție, read-only, de către chat, înaintea feliilor F1 și F3** (nu se ghicește; L15):
definițiile complete ale `whatsapp_messages_processed` și `whatsapp_imports_log` (coloane, tipuri, CHECK-ul de status cu lista exactă, UNIQUE, FK-uri, indexuri,
RLS + politici, GRANT-uri), politicile reale ale bucketului `whatsapp-motorina-bonuri` și configurația lui (MIME, mărime, public/privat), definițiile
`v_alimentari_fara_santier` și `v_whatsapp_analytics`, dacă există deja helperi de drept pe Logistică (`fn_logistica_poate_scrie` / `fn_logistica_poate_sterge`
din designul LOT C D1) și politicile de pe `logistica_alimentari`, dacă `logistica_alimentari` are vreo coloană de timp al tranzacției (`tranzactie_la` /
`ora_alimentare` — în migrări nu există), numărul de rânduri pe status în `whatsapp_messages_processed` și câte au `photo_path` sub `orphan/`.

## 2. Constatările auditului → unde se rezolvă

| # | Constatare (06.12.2026) | Rezolvare | Felia |
|---|---|---|---|
| P1-1 | parser: formate de dată / oră, validare calendaristică, linii nerecunoscute lipite la mesajul anterior, evenimente de sistem netratate | contract de format (§3.3), linii nerecunoscute raportate, completitudine | F2 |
| P1-2 | identitatea mesajului = nume afișat + minut + 50 caractere | identitate (grup, id WhatsApp) + amprentă de conținut; reconciliere controlată a istoricului | F3 |
| P1-3 | potrivirea Rompetrol fără litri / oră; preconfirmare pe euristică | potrivire pe vehicul + litri + timp cu toleranțe aprobate; echivalenți la om | F4 (+ `tranzactie_la` din importul Rompetrol) |
| P1-4 | `UPDATE` fără CAS, scrieri neatomice, 0 rânduri = succes | un RPC per intenție (alocare + dovadă + stare mesaj), CAS pe versiune, cheie de idempotență | F4 |
| P1-5 | OCR-ul suprascrie poza / decizia manuală, mai multe bonuri pe o alimentare | doar propunere (F0, gata); atașare doar prin RPC-ul de confirmare (F4) | F0, F4 |
| P1-6 | `ambig` / `no_match` excluse definitiv la reimport; poză absentă = pierdută | stări explicite ale mesajului + reluare | F5 |
| P1-7 | drepturi diferite UI / edge / Storage; nivelul de acces necitit în edge | un predicat, patru locuri (§3.10) | F1 |
| P2-8 | citiri fără paginare completă, `.in()` uriaș, eroare ignorată | `paginareKeyset`, `.in()` pe bucăți, eroarea oprește analiza | F2 (ecran), F6 (edge) |
| P2-9 | lanțul bon–autor–oră incomplet (grup, arhivă, text brut, `import_log_id`) | registrul arhivelor + mesajelor cu amprente (§3.11) | F3 |
| P2-10 | OCR fără revendicare, buget, schemă completă | revendicare cu expirare, rezervare de cost, schemă (parțial în F0) | F6 |
| P3-11 | indicatori UI care sugerează dovadă completă | etichete derivate din starea reală (propus / confirmat / dovadă lipsă) | F4 |

## 3. Modelul țintă

### 3.1 Sursele

1. **Arhiva WhatsApp** a unui grup de raportare (câte unul pe lot + grupul Rompetrol). Două origini: (a) exportul de pe telefon (azi), fără identificatori;
   (b) **arhiva asistentului firmei**, zilnic, câte una pe grup, cu interval explicit și suprapunere peste ziua precedentă. Formatul `.txt` rămâne cel al
   exportului WhatsApp (citibil de om, compatibil cu parserul), iar asistentul adaugă un **manifest** (§3.3) cu identificatorii pe care exportul nu-i are.
2. **Tranzacțiile Rompetrol**: azi din Excelul portalului Fill&Go, manual. O sursă automată (API / raport pe mail) se discută separat; specificația nu depinde
   de ea, dar îi lasă locul (§3.13).

### 3.2 Identitatea mesajului

- **Identitatea tare**: `(grup_cheie, wa_mesaj_id)` — identificatorul mesajului dat de WhatsApp, prezent în manifestul asistentului. Stabilă la schimbarea agendei,
  a numelui afișat, a recomprimării pozei.
- **Amprenta de conținut** (rezervă, pentru exporturile de pe telefon și pentru recunoașterea aceluiași mesaj venit pe două căi):
  `sha256(grup_cheie | ts_local la minut | autor_afisat normalizat | text complet normalizat | sha256 al pozei sau, dacă poza lipsește din arhivă, numele fișierului)`.
  Textul **complet** (nu 50 de caractere), poza în amprentă (două poze fără text, același autor, același minut ≠ același mesaj), grupul în amprentă.
  Normalizarea textului păstrează granițele de rând (L11) și scoate doar marcajele invizibile (LRM) și spațiile de la capete.
- **Autorul**: `autor_cheie = sha256(grup_cheie | identificator WhatsApp al expeditorului)` (din manifest; numărul de telefon nu se stochează) + `autor_afisat`
  (eticheta din arhivă, informativă). Legătura autor_cheie → angajat o face un om (tabel `wa_autori`), opțional; numele afișat **nu participă** la nicio decizie.
- **Reconcilierea istoricului** (mesajele deja în `whatsapp_messages_processed`, identificate cu hash-ul vechi): nu se rescrie identitatea veche. Se trage o
  **linie de tăiere** (data primei arhive a asistentului): ce e înainte rămâne pe `msg_hash`; ce vine după intră pe identitatea nouă. Pentru suprapunerea
  dintre cele două (prima arhivă a asistentului acoperă zile deja importate de pe telefon) se face o reconciliere **controlată**: un rând nou e considerat
  „același mesaj” cu un rând vechi doar dacă au aceeași zi și același minut, același sha256 al pozei (sau același nume de fișier când poza nu e în arhivă) și
  același text complet; orice altceva = candidat „posibil același”, arătat omului (ecranul de reconciliere), niciodată decis automat. Rândul vechi primește
  `wa_mesaj_id` (legătură), nu se șterge.

### 3.3 Contractul de format al arhivei

**Formatul nativ (telefon)**, acceptat explicit, fiecare linie-antet ancorată `^…$` (L13):
- Android (en-US): `M/D/YY, H:MM - Autor: text` și `M/D/YYYY, H:MM AM/PM - Autor: text`;
- Android (ro / 24 h): `DD.MM.YYYY, HH:MM - Autor: text`;
- iOS: `[DD.MM.YYYY, HH:MM:SS] Autor: text` (cu sau fără LRM înainte de `[`).
Data se validează **calendaristic** (luna 1–12, ziua validă în lună; `21/05/26` în formatul lună/zi = linie nerecunoscută, nu „2027”). Ordinea zi/lună pentru
Android **se declară în ecran** (lună/zi sau zi/lună) și se verifică pe toată arhiva: dacă vreo dată ar fi invalidă în ordinea declarată, arhiva e refuzată cu
lista liniilor. Fusul: ora din export e ora locală a telefonului; se interpretează ca `Europe/Bucharest` (nu `new Date(y, m, d)` în fusul browserului).

**Formatul asistentului** (fix, independent de limba WhatsApp Web): `_chat.txt` în formatul iOS de mai sus **plus** `manifest.json`:

```
{ "versiune": 1, "generator": "asistent", "grup_cheie": "<sha256 al identificatorului grupului>", "grup_nume": "…",
  "interval": { "de_la": "2026-12-01T00:00:00+02:00", "pana_la": "2026-12-02T00:00:00+02:00" },
  "mesaje": [ { "wa_mesaj_id": "…", "autor_cheie": "…", "autor_afisat": "…", "ts": "2026-12-01T07:14:33+02:00", "text": "…",
               "atasamente": [ { "fisier": "…jpg", "sha256": "…", "octeti": 123456, "mime": "image/jpeg" } ],
               "editat_la": null, "sters": false, "citeaza": null } ],
  "evenimente_sistem": 3, "total_linii_txt": 412 }
```
Textul din manifest e **sursa** pentru mesajele asistentului; `_chat.txt` se parsează și el, iar diferențele (număr de mesaje, text) se raportează.

**Linii nerecunoscute, continuări, evenimente.** O linie fără antet e **continuare** a mesajului anterior doar dacă nu seamănă cu un antet (nu începe cu
cifră + `/` sau `.`, nici cu `[` + cifră). O linie care seamănă cu un antet dar nu se parsează = **linie nerecunoscută**: se raportează (număr de linie + text) și
**nu se lipește** la mesajul anterior; arhiva e `completă = false` până le lămurește un om (L12). Evenimentele de sistem (criptare, intrare / ieșire din grup,
„mesaj șters”, „acest mesaj a fost editat”, `<Media omitted>` / „Imagine omisă”) se clasifică explicit, nu intră la mesaje. Un mesaj **editat** (în manifest) se
înregistrează ca versiune nouă a aceluiași `wa_mesaj_id` (textul vechi rămâne în istoric); un mesaj **șters** marchează dovada ca „retrasă de autor”, nu
șterge nimic.

**Completitudine** (L12): `total_linii = antete + continuări + evenimente + nerecunoscute` se verifică identic; atașamentele menționate în text se numără față
de fișierele din arhivă (lipsă = `esec_media`, nu `no_match`); dintre mai multe atașamente ale aceluiași mesaj se păstrează **toate** (nu primul). Fișierul
`.txt` se alege explicit (dacă sunt mai multe, omul alege; nu „ultimul din arhivă”).

### 3.4 Timpul

Totul `timestamptz`, interpretat și afișat în `Europe/Bucharest`. Ferestrele de potrivire se calculează pe timestamp, nu pe zi calendaristică UTC (în F0 ziua
mesajului se ia din UTC — acceptabil pentru o propunere, corectat în F4 prin potrivirea pe timestamp).

### 3.5 Tabelele noi (felia F3 / F4; migrare NEAPLICATĂ, revenire în `supabase/revenire/`)

Tabelele vechi (`whatsapp_messages_processed`, `whatsapp_imports_log`) **rămân** (istoric + dedup pe perioada de dinaintea liniei de tăiere); codul nou nu mai
scrie în ele după F3. Toate tabelele noi: `ENABLE RLS` + `FORCE`, politici pe predicatul §3.10, GRANT doar `authenticated` / `service_role`, coloanele de
proveniență scrise de server (trigger BEFORE; L08).

| Tabel | Rol | Coloane (esențial) | Unicitate |
|---|---|---|---|
| `wa_grupuri` | grupurile de raportare | `cheie` (sha256 identificator), `nume`, `lot_hint`, `activ` | `cheie` |
| `wa_arhive` | o arhivă importată | `grup_cheie`, `origine` (`telefon` / `asistent`), `interval_de_la/pana_la`, `sha256_zip`, `sha256_txt`, `sha256_manifest`, `nume_fisier`, `octeti`, `linii_total/antete/continuari/evenimente/nerecunoscute`, `mesaje_total/noi/existente`, `completa`, `incarcat_de` (auth.uid(), trigger), `incarcat_la`, `cheie_intentie` uuid | `sha256_zip` (aceeași arhivă nu se înregistrează de două ori), `cheie_intentie` |
| `wa_mesaje` | un mesaj (identitatea) | `grup_cheie`, `wa_mesaj_id` (nullable: lipsă la telefon), `amprenta`, `autor_cheie` (nullable), `autor_afisat`, `ts`, `text_brut`, `text_norm`, `atasamente` jsonb (`[{fisier, sha256, cale_storage, mime, octeti, prezent}]`), `versiune_text` int, `arhiva_id` (prima arhivă), `stare` (§3.9), `versiune` int (CAS; trigger +1 la orice UPDATE), `legacy_msg_hash` (legătura spre rândul vechi, nullable), `sters_de_autor`, `editat_la` | `(grup_cheie, wa_mesaj_id)` unde `wa_mesaj_id IS NOT NULL`; `(grup_cheie, amprenta)` |
| `wa_linii_nerecunoscute` | ce n-a înțeles parserul | `arhiva_id`, `nr_linie`, `text`, `lamurit_de/la`, `decizie` (`ignorat` / `mesaj` + `wa_mesaj_id`) | `(arhiva_id, nr_linie)` |
| `wa_propuneri` | legătura propusă mesaj → alimentare | `mesaj_id`, `alimentare_id`, `tip` (`text` / `ocr`), `vehicul_id`, `litri_mesaj`, `delta_minute`, `delta_litri`, `scor` jsonb (componentele, nu un număr), `stare` (`propus` / `confirmat` / `respins` / `expirat`), `propus_de` (`auth.uid()` al celui care a rulat; serverul), `confirmat_de/la`, `motiv`, `versiune` | parțial: `(alimentare_id)` unde `stare IN ('propus','confirmat')` — **o dovadă pe alimentare**; `(mesaj_id)` unde `stare IN ('propus','confirmat')` |
| `wa_actiuni` | jurnalul intențiilor (idempotență) | `cheie` uuid, `tip`, `payload_hash`, `rezultat` jsonb, `de`, `la` | `cheie`; aceeași cheie + alt hash = eroare (L04) |
| `wa_autori` | autor_cheie → angajat (opțional) | `autor_cheie`, `employee_id`, `setat_de/la` | `autor_cheie` |

Pe `logistica_alimentari`: coloana nouă `tranzactie_la timestamptz` (nullable), scrisă de importul Rompetrol din timestamp-ul Excelului (și de sursa automată);
`data_alimentare` rămâne (derivabilă) pentru tot ce o citește azi. Dacă pe producție există deja o coloană echivalentă, se folosește aceea (de citit).

### 3.6 Potrivirea (text și OCR)

Candidat = alimentare a **aceluiași vehicul**, `site_id IS NULL`, fără dovadă (`whatsapp_poza_path IS NULL`, `ocr_status` nu e decizie manuală), **nereferită** de
o propunere / confirmare vie, cu:
- **timp**: `|ts_mesaj − tranzactie_la| ≤ T_min` (parametru; propunere 360 min) când `tranzactie_la` există; altfel aceeași zi calendaristică (Europe/Bucharest)
  ± 1 zi, caz marcat `timp_doar_zi` (nu permite atașare automată);
- **litri**: `|litri_mesaj − cantitate_litri| ≤ max(L_abs, L_rel × cantitate_litri)` (parametri; propunere 2 L și 3 %); mesaj fără litri = `litri_lipsa` (nu permite
  atașare automată); un bon de 500 L nu mai poate ajunge pe o tranzacție de 50 L;
- **șantier**: detectat din text pe aliasurile șantierelor (ca azi); OCR nu dă șantier → propunerea OCR nu are șantier, omul îl alege la confirmare.

Clase: **A** = exact un candidat, timp pe timestamp și litri în toleranță, format strict → *atașare automată permisă dacă owner-ul o aprobă (§5)*; **B** = exact un
candidat, dar `timp_doar_zi` sau `litri_lipsa` → propunere; **C** = ≥ 2 candidați în toleranțe (echivalenți) → propunere **fără** alimentare, omul alege dintre
candidați; **D** = niciun candidat → mesajul trece în `in_asteptare_tranzactie` (tranzacția încă neimportată) — se reia la următorul import Rompetrol (F5).
OCR = mereu propunere (niciodată A). Scorul se stochează pe componente (`{vehicul, timp_min, litri_delta, format_strict, santier}`), nu ca procent euristic (L11).
Parametrii (T_min, L_abs, L_rel) stau într-un rând de configurare (`logistica_setari` sau tabel propriu) cu istoric; nu constante în cod.

### 3.7 Scrieri atomice pe server (L01, L02, L04–L06)

Toate scrierile legate trec prin RPC-uri `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE EXECUTE FROM PUBLIC`, GRANT doar `authenticated`;
identitatea = `auth.uid()` (NULL = refuz); dreptul = predicatul §3.10, verificat **după** lock (L01); erorile de business se întorc ca `{ ok: false, motiv }`, nu ca
excepții (ecranul le arată; 0 rânduri nu e succes).

| RPC | Face | Ordinea lock-urilor (scrisă în corp) |
|---|---|---|
| `fn_wa_arhiva_inregistreaza(p_cheie uuid, p_arhiva jsonb, p_mesaje jsonb, p_linii jsonb)` | inserează arhiva + mesajele (`INSERT … ON CONFLICT DO NOTHING RETURNING`, apoi `SELECT` pe cheie — fără SELECT-apoi-INSERT) + liniile nerecunoscute; întoarce pentru fiecare mesaj `nou` / `existent` (+ id); același `p_cheie` cu același hash = același rezultat; `sha256_zip` deja înregistrat = `existent`, nimic scris | `pg_advisory_xact_lock(hash(grup_cheie))` → `wa_arhive` → `wa_mesaje ORDER BY ts, wa_mesaj_id` |
| `fn_wa_propuneri_scrie(p_cheie uuid, p_propuneri jsonb)` | scrie propunerile calculate (text sau OCR) ca `propus`; refuză pe cele a căror alimentare are deja dovadă / propunere vie (unicitatea parțială + verificare după lock); mesajul trece în `propus` / `ambiguu` | advisory pe grup → `logistica_alimentari FOR SHARE` (doar citire protejată) → `wa_mesaje FOR UPDATE ORDER BY id` → `wa_propuneri` |
| `fn_wa_propunere_confirma(p_cheie uuid, p_propunere_id, p_versiune, p_site_id)` | **atașarea**: `logistica_alimentari` (site_id, `whatsapp_caption/autor/msg_dt`, `whatsapp_poza_path` = calea pozei mesajului, `sursa_alocare_santier = 'whatsapp_v2'`, `ocr_status = 'pending'`, `aloc_santier_de = auth.uid()`, `aloc_santier_la`) **doar dacă** `site_id IS NULL`, fără poză, fără decizie manuală, propunerea încă `propus` cu `versiune = p_versiune`; propunerea → `confirmat`; mesajul → `alocat`; alte propuneri `propus` pe aceeași alimentare → `expirat` (motiv `inlocuit`); jurnal `wa_actiuni` | advisory `(alimentare_id)` → `logistica_alimentari FOR UPDATE` → `wa_propuneri FOR UPDATE ORDER BY id` → `wa_mesaje FOR UPDATE`; nu se ține lock pe rânduri ale altui modul (alimentarea e a Logisticii; dacă vreun trigger străin blochează, `NOWAIT`) |
| `fn_wa_propunere_respinge(p_cheie uuid, p_propunere_id, p_versiune, p_motiv)` | propunerea → `respins`; mesajul → `ambiguu` (omul poate alege alt candidat) sau `ignorat` (motiv explicit) | ca mai sus, fără alimentare |
| `fn_wa_mesaje_reia(p_cheie uuid, p_mesaj_ids bigint[])` | mesajele din `in_asteptare_tranzactie` / `ambiguu` / `esec_media` → `nou` (reintră la potrivire) | advisory pe grup → `wa_mesaje FOR UPDATE ORDER BY id` |

Clientul: cheia de intenție (UUID) se generează **înaintea** primului `await`, se scrie în `localStorage` pe cheie (o intrare per intenție), se refolosește la
retry; 5xx / timeout / rețea = **necunoscut** → se recitește starea din BD (sau se reapelează RPC-ul cu aceeași cheie), nu se regenerează cheia, nu se declară
nici succes nici eșec (L05). Trigger BEFORE UPDATE pe `wa_mesaje` / `wa_propuneri` incrementează `versiune` la orice scriere (și pe căile directe), iar
politicile RLS de UPDATE pe aceste tabele **nu permit** clientului să schimbe `stare`, `alimentare_id`, `propus_de` (doar RPC-ul, ca DEFINER; L07).

### 3.8 OCR-ul orfanilor (edge `detect_plate_orphan_msgs`)

- **F0 (gata)**: doar propunere; nimic pe alimentări; CAS pe mesaj; erori verificate; schema răspunsului validată.
- **F4**: edge-ul scrie prin `fn_wa_propuneri_scrie` cu **JWT-ul utilizatorului** (client Supabase construit cu antetul `Authorization` al cererii → `auth.uid()`
  este omul care a apăsat butonul; L08), iar `service_role` rămâne doar pentru descărcarea pozei și jurnalul de consum.
- **F6**: revendicare durabilă per mesaj (`ocr_lease_until`, `ocr_lease_token`, CAS la preluare și la eliberare — L03), rezervare de cost **înaintea** apelului
  plătit (rând în `ai_usage_log` cu `rezervat` → `consumat` / `cost_necunoscut`, fără retry automat la timeout — L22), limită de octeți pe poză înaintea apelului,
  răspunsul validat complet (tipuri, interval), coada citită pe chei.
- Prompt / model / praguri intră în cheia rezultatului (`versiune_detector`): o schimbare de prompt nu „reconfirmă” rezultate vechi (L03).

### 3.9 Stările mesajului și reluarea (F5)

```
nou ──► propus ──► alocat                 (confirmare: fn_wa_propunere_confirma)
 │        │
 │        └──► ambiguu (respins / echivalenți)  ──► propus (omul alege alt candidat) | ignorat (motiv)
 ├──► in_asteptare_tranzactie (clasa D)        ──► nou (fn_wa_mesaje_reia, la importul Rompetrol următor sau manual)
 ├──► cesiune (subcontractor, ca azi)
 ├──► esec_media (poză menționată, lipsă în arhivă / upload refuzat) ──► nou (când o arhivă nouă aduce poza)
 ├──► fara_continut (fără text util, fără poză)
 └──► ignorat (decizie umană, cu motiv)
```
Separarea cerută de audit: „**mesaj cunoscut**” (există în `wa_mesaje`, deci nu se dublează la reimport) ≠ „**procesare încheiată**” (`alocat`, `cesiune`,
`ignorat`, `fara_continut`). Reimportul aceleiași arhive (A→A) = 0 scrieri; arhiva asistentului peste exportul de telefon (A→B, B→A) = aceleași mesaje
recunoscute pe amprentă, 0 alocări noi. Tabelul vechi `whatsapp_messages_processed` nu se mai folosește la dedup după linia de tăiere.

### 3.10 Drepturi aliniate (F1)

Un singur predicat în BD, `fn_logistica_import_motorina_drept()` (`sql`, `STABLE`, `SECURITY DEFINER`, EXECUTE doar `authenticated` / `service_role`):
`is_owner` **sau** intrare în `user_module_access` pe modulul exact `logistica` cu `access_level = 'admin'` (importul e act administrativ; rolul singur nu ajunge
— regula de acces dual). Dacă pe producție există deja `fn_logistica_poate_sterge` cu aceeași regulă, se refolosește.
Folosit identic în: **ecran** (butonul citește `rpc('fn_logistica_import_motorina_drept')`, nu recompune regula), **edge** (`acces.ts` cheamă același RPC cu
JWT-ul utilizatorului; azi edge-ul acceptă `admin_logistica` cu nivel `viewer` — se închide), **Storage** (politicile bucketului: SELECT / INSERT pe predicat +
calea obiectului sub `arhive/` sau `mesaje/`; **fără UPDATE** — căile sunt adresate pe conținut, deci nu există „înlocuire”; DELETE owner), **RLS** pe tabelele
`wa_*` și pe cele două tabele vechi. Testat cu utilizator non-owner (`SET LOCAL ROLE authenticated` + `request.jwt.claim.sub`) pe fiecare cale (L25).

### 3.11 Dovada (F3)

Lanțul păstrat: **bon** (poza: `sha256`, calea `mesaje/<grup>/<AAAA-LL>/<sha256>.<ext>` — adresare pe conținut, deci urcarea e idempotentă fără `upsert`) →
**autor** (`autor_cheie` + `autor_afisat`) → **oră** (`ts` cu fus) → **grup** (`grup_cheie`) → **arhivă** (`sha256_zip`, `sha256_txt`, `sha256_manifest`, cine a
urcat, când) → **confirmare** (`wa_propuneri.confirmat_de/la`, `wa_actiuni`). Textul brut al mesajului se păstrează întreg. Varianta originală primită se
păstrează; derivata folosită de OCR (recomprimată) e separată și legată de același mesaj. Retenția arhivelor zip întregi = decizie owner (§5).

### 3.12 Paginare și citiri (L23)

Toate listele care pot depăși 1 000 de rânduri (alimentări fără șantier, vehicule, mesaje, propuneri) se citesc pe chei cu `paginareKeyset` (există în
`src/hrDeciziiUtil.js`); `.in()` pe bucăți de ≤ 200 valori; orice eroare oprește analiza cu mesaj (nu „0 duplicate”). Filtrele (Rompetrol, stări finale) pe server.

### 3.13 Locul sursei automate Rompetrol (F7)

Importul rămâne manual azi. Pentru o sursă automată viitoare: `logistica_importuri_rompetrol` primește `sursa` (`fill_go_excel` / `api` / `mail`) și fiecare
tranzacție o **cheie de tranzacție** (`sha256(card | tranzactie_la | litri | stație)`, UNIQUE pe `logistica_alimentari` unde `statie_combustibil = 'Rompetrol'`),
ca aceeași tranzacție venită pe două căi să nu se dubleze. Potrivirea (§3.6) citește doar `active_id`, `tranzactie_la`, `cantitate_litri` — indiferent de sursă.
Orice automatizare nouă primește fișa de securitate din registrul automatizărilor (conținut extern citit, ce scrie, identitate, cine o pornește).

## 4. Feliile, în ordinea riscului

Fiecare felie = un branch, un PR draft, review Jakarinos până la GO; migrările NEAPLICATE, cu revenire testată apply → rollback → re-apply (PGlite local, clonă la
chat), postcondiții și amprentă pe lista exactă de obiecte (L14, L15). Cod de ecran și logică: `vitest`; edge: `deno test`.

| Felia | Scop | Atinge | Probe | Depinde de |
|---|---|---|---|---|
| **F0** OCR doar propunere | P1-5 (+ CAS pe scrierile OCR) | `detect_plate_orphan_msgs/handler.ts`, `ImportWhatsAppModal.jsx`, `src/lib/ocrOrfaniPropuneri.js` | Deno 36 (bază falsă cu CAS real), vitest, build — **PR deschis** | — |
| **F1** drepturi aliniate | P1-7 | migrare: `fn_logistica_import_motorina_drept`, politici bucket (INSERT pe prefix, fără UPDATE), RLS pe cele două tabele vechi; `acces.ts` (nivelul de acces), `Logistica.jsx` (butonul prin RPC) | PGlite: predicat × (owner, admin modul, editor modul, rol fără modul, viewer), politici Storage deparsate; Deno pe poartă; **cere citirea producției (§1)** | citirea prod |
| **F2** parser + contract | P1-1, P2-8 (ecran) | `src/lib/whatsappArhiva.js` (pur), `ImportWhatsAppModal.jsx` (raportul liniilor nerecunoscute, alegerea `.txt`, ordinea zi/lună, paginare) | vitest: fiecare format pozitiv + negativ, calendar, continuări vs nerecunoscute, evenimente, completitudine (numitor determinist), manifest ↔ txt | — (fără BD) |
| **F3** identitate + registru | P1-2, P2-9 | migrare: `wa_grupuri`, `wa_arhive`, `wa_mesaje`, `wa_linii_nerecunoscute`, `wa_autori`, `wa_actiuni`, `fn_wa_arhiva_inregistreaza`, triggere de versiune/proveniență; ecranul scrie prin RPC; ecran de reconciliere pentru suprapunere | PGlite: idempotență (aceeași cheie, alt hash), unicități, reimport A→A / A→B / B→A = 0 rânduri noi, RLS ca non-owner; vitest pe amprentă (text complet, poză, grup) | F1, F2, citirea prod |
| **F4** potrivire v2 + propuneri + confirmare | P1-3, P1-4, P1-5 (atașarea), P3-11 | migrare: `wa_propuneri`, `tranzactie_la`, `fn_wa_propuneri_scrie/confirma/respinge`, parametri toleranțe; `src/lib/whatsappPotrivire.js` (pur); `ImportWhatsAppModal` (aplică prin RPC), `ConfirmareAITab` (listează propunerile, confirmă/respinge prin RPC), `ImportRompetrolModal` (scrie `tranzactie_la`), edge-ul scrie prin RPC cu JWT-ul utilizatorului | PGlite: ordinea lock-urilor, CAS (versiune veche = conflict), unicitatea parțială (a doua propunere pe aceeași alimentare = refuz), dovada existentă protejată, idempotență; **două sesiuni reale** pe clonă (confirmare concurentă = una reușește, una conflict); vitest pe clase A–D cu toleranțe, echivalenți, 500 L vs 50 L | F3 |
| **F5** reluare + reimport | P1-6 | `fn_wa_mesaje_reia`, buton „Reia nealocatele”, reluarea automată la import Rompetrol (doar marcare `nou`, fără scriere pe alimentări) | PGlite + vitest: stări și tranziții, A→A/A→B/B→A | F4 |
| **F6** OCR durabil | P2-10, P2-8 (edge) | `handler.ts`: revendicare cu expirare, rezervare de cost, limită octeți, schemă, chei; `ai_usage_log` cu `rezervat` / `cost_necunoscut` | Deno: două apeluri paralele nu procesează același mesaj; timeout = cost necunoscut, fără retry | F4 |
| **F7** sursa automată Rompetrol (loc) | — | `sursa`, cheia de tranzacție (UNIQUE), documentul de interfață | PGlite: duplicatul aceleiași tranzacții pe două căi = refuz | F4 |

După F5, codul vechi care scrie în `whatsapp_messages_processed` / calea `orphan/` se retrage (felie de curățenie, după deploy și o perioadă de paralel).

## 5. Decizii pentru owner (fiecare cu recomandare)

1. **Toleranțele potrivirii**: T = 360 min pe timestamp (altfel aceeași zi ± 1, fără atașare automată), litri = max(2 L, 3 %). *Recomandare: da; parametri cu
   istoric, nu constante.*
2. **Atașarea automată** pentru clasa A (un singur candidat, timp + litri în toleranțe, format strict): da / nu. *Recomandare: nu în cele două săptămâni de
   paralel (totul propunere); apoi da, dacă paralelul a dat 0 atașări greșite.*
3. **Dreptul de import și confirmare**: owner sau modulul Logistică la nivel `admin` (fără rol). *Recomandare: da; cine are azi doar rolul `admin_logistica` cu
   nivel mai mic primește nivelul, dacă trebuie să importe (drept acordat explicit de owner).*
4. **Retenția arhivelor zip** întregi (dovadă): se păstrează în bucket (sub `arhive/`) 24 de luni / doar `.txt` + manifest + poze. *Recomandare: zip-ul întreg
   24 de luni (spațiul e mic față de poze).*
5. **Istoricul**: linie de tăiere la prima arhivă a asistentului + reconciliere umană doar pentru suprapunere. *Recomandare: da; nu se rescrie identitatea veche.*
6. **Autorii**: legătura autor → angajat (pentru dovadă și rapoarte) o face un om, opțional. *Recomandare: da, opțional, fără număr de telefon stocat.*
7. **Manifestul asistentului**: formatul din §3.3 e contractul cu cine scrie asistentul. *Recomandare: aprobat acum, ca arhivele din paralel să-l aibă deja.*

## 6. Rularea în paralel (două săptămâni, din recomandările auditului)

- câte o arhivă pe grup, același interval explicit, suprapunere controlată peste ziua precedentă; generatorul în format fix și fus `Europe/Bucharest`;
- comparația se face **în analiză** pe același instantaneu de alimentări (nu două importuri aplicate succesiv);
- inventar independent pe grup / zi: mesaje, atașamente, autori stabili, ore, texte, evenimente editate / șterse; fiecare diferență explicată, zero pierderi
  neexplicate;
- cazuri incluse: aceeași mașină de două ori pe zi, poze fără text, mesaje întârziate, autori redenumiți, trecerea peste miezul nopții, atașamente lipsă,
  bonuri recomprimate (lizibilitate);
- reimport A→A, A→B, B→A + timeout + concurență **în mediu de test**: zero alocări / cesiuni suplimentare, zero suprascrieri de dovezi sau decizii manuale.

## 7. Lecțiile de review (L01–L25) în specificație

L01 lock-urile înaintea verificărilor în toate RPC-urile (§3.7), CAS în client (`.eq` pe starea deciziei + `.select('id')`). L02 alocare + dovadă + stare mesaj
într-un singur RPC; nicio înlănțuire client. L03 confirmarea cu `versiune` citită; `versiune_detector` în cheia rezultatului OCR. L04 cheie UUID per intenție +
`payload_hash` în `wa_actiuni`; `INSERT … ON CONFLICT DO NOTHING RETURNING`. L05 5xx / timeout = necunoscut, recitire, aceeași cheie. L06 ordinea lock-urilor
scrisă în fiecare RPC (§3.7), rândurile altui modul `NOWAIT`. L07 regulile în BD (RLS pe `stare` / `alimentare_id`, unicități parțiale), nu doar în ecran. L08
`auth.uid()`; edge-ul scrie cu JWT-ul utilizatorului; proveniența prin trigger. L09 modulul exact `logistica` + nivel, pe fiecare id atins (alimentarea
candidată a vehiculului). L10 fără secrete noi; identificatorii WhatsApp doar ca hash. L11 scorul pe componente, nu procent; textul complet în amprentă. L12
completitudinea arhivei cu numitor determinist; nimic nu dispare tacit (linii nerecunoscute, atașamente lipsă). L13 formate ancorate, pozitive + negative; parser
extern (manifest) validat. L14 migrări într-o tranzacție, preflight pe date, revenire testată. L15 amprentă pe lista exactă de obiecte (allow-list) înainte / după.
L16 unicități canonice (`(grup, wa_mesaj_id)`, `(grup, amprenta)`, propunere vie pe alimentare, cheia de tranzacție). L17 `timestamptz` în `Europe/Bucharest`;
litrii cu helperul existent de numere. L18 eroare ≠ gol (analiza se oprește la eroare; `fara_candidata` ≠ `no_match`). L19 un predicat de drept, patru locuri; o
funcție de potrivire (JS) + paritate cu validarea din RPC pe același tabel de cazuri. L20 gărzile noi testate și pe căile legitime (respingere, reluare, mesaj
șters). L21 răspunsul OCR validat pe schemă; gol = fără scriere. L22 rezervare de cost înaintea apelului; timeout = cost necunoscut, fără retry. L23 keyset peste
tot; `.in()` pe bucăți. L24 token de generație în ecranul de import / confirmare; modalul nu se mai închide din callback. L25 expected din surse independente,
RLS ca non-owner, două sesiuni reale la concurență, fixturi cu FK / CHECK reale.
