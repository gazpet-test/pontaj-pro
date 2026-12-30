# Invitații externe în Ofertare (SAP Ariba și alte platforme) — SPECIFICAȚIE

Stare: **propunere, de aprobat de owner** (revizia 2, după review-ul Jakarinos r1). Data: 17.12.2026. Doar document: nimic implementat, nicio migrare,
nimic în ERP. Modul: Ofertare. Automatizare înrudită: redirecționarea Apps Script din 17.12.2026 (`automatizari` #196).

## 1. De ce
Gazpet e furnizor înregistrat la un client din petrol și gaze, care trimite tot prin **SAP Ariba**: cereri de ofertă, chestionare, evenimente
de licitație, de pe adrese `*@eusmtp.ariba.com`. Mailurile ajung azi în căsuța owner-ului, iar din 17.12 un Apps Script le redirecționează la `office@`.
Volumul crește. Riscul: o invitație cu termen scurt rămâne necitită într-o căsuță personală, iar Ofertarea nu știe de ea.

**Ținta:** fiecare invitație externă apare în Ofertare ca înregistrare **„de verificat”**, cu termenul vizibil și cu alerte înainte de termen.
Un om decide ce urmează: o leagă de o licitație nouă sau existentă, sau o ignoră motivat.

**Anti-obiective:**
- ERP-ul acționează pe conținutul mailului: deschide linkuri, răspunde, acceptă evenimente, pornește AI plătit, creează sau leagă singur licitații;
- textul mailului e tratat ca instrucțiune sau ca dovadă (e conținut extern, CLAUDE.md pct. 10): expeditorul, termenul și linkurile pot fi false;
- mailuri pierdute sau dublate tacit; mailuri trimise oamenilor ca efect al unui mail extern.

## 2. Cum intră mailurile în ERP (decizia 1)
Niciuna dintre variante nu dovedește că expeditorul e chiar platforma (vezi pct. 4): diferă doar fiabilitatea, recuperarea și suprafața.

| | A. Resend inbound pe adresă dedicată | B. ERP citește Gmail (OAuth) | **C. Apps Script-ul existent trimite și în ERP** |
|---|---|---|---|
| Fiabilitate | Bună; depinde de MX + webhook. Ariba trebuie mutat pe adresa nouă (proces la client). | Bună; cron în ERP, fără script intermediar. | Depinde de căsuța personală, de triggerul scriptului și de cotele Apps Script (timp/rulare, apeluri/zi). |
| Recuperare | Reîncercările webhook-ului (limitate); istoricul vechi nu intră. | Directă: ERP-ul recitește din Gmail. | Gmail rămâne arhiva: eticheta „preluat” + reconcilierea zilnică (pct. 6) găsesc ce lipsește; recuperarea = rerulare pe id-ul Gmail. |
| Securitate | Secret webhook nou; semnătura dovedește doar livrarea webhook-ului. Căsuța dedicată conține doar invitații. | Token OAuth în ERP pe o căsuță personală cu mult alt conținut: suprafața cea mai mare. | Secret nou în antet; ERP-ul nu are acces la căsuță, primește doar ce filtrează scriptul. Riscul principal = secretul (pct. 5). |
| Cost operațional | Domeniu/MX, secret, schimbare în profilul Ariba. | Consimțământ OAuth, rotirea tokenului, filtrarea în ERP. | Script versionat în repo + secret + rotație (task #51). Cel mai mic. |

**Recomandare: C acum.** Funcția edge și modelul de date sunt aceleași pentru A și C (alt adaptor de intrare). **Trecem la A** când se întâmplă oricare:
(1) reconcilierea găsește mailuri neînregistrate după 24 h de cel puțin 2 ori într-o lună; (2) o rulare a scriptului atinge 50% din plafonul de timp
sau volumul trece de 50 de invitații/zi; (3) căsuța owner-ului încetează să fie adresa din profilul Ariba.

**Ce NU preluăm din `ofertare-rfq-inbox`** (tiparul vechi Apps Script → edge): cheia `service_role` folosită pe tabele direct, HTTP 200 și la erori,
lipsa idempotenței, `upsert: true` în Storage, `fail()` cu mesajul brut. Din el rămân doar ideea de script + secret în antet și procedura de rotație.

## 3. Poarta automatizării (CLAUDE.md pct. 7 și 10)
Ingestia citește conținut extern **și** scrie în ERP, deci intră sub regula tare de la pct. 7. Propunerea e o **poartă acceptată explicit de owner**
(„da” nr. 1, pct. 12), cu perimetrul scris exact:
- **Ce scrie automat, și nimic altceva:** un rând nou în starea `noua` („de verificat”) în `ofertare_invitatii_externe`, fișierele lui în bucketul
  privat și **o notificare în clopoțelul intern** al Ofertării, cu șablonul fix din pct. 9. Plus rândurile tehnice de jurnal / reconciliere (pct. 6).
- **Ce nu face niciodată automat:** nu modifică un rând existent (în afara etapelor propriului rând, pct. 6), nu leagă, nu creează licitații, nu
  confirmă termene, nu deschide linkuri, nu pornește AI, nu trimite mail, WhatsApp sau SMS nimănui.
- **Mailul intern de semnalare: OPRIT în v1.** Pct. 10 nu face excepție pentru destinatari interni. Se poate porni doar printr-o decizie separată a
  owner-ului („da” nr. 3), după ce v1 a rulat; până atunci semnalarea stă doar în ERP.
- Poarta de rol pentru tot ce urmează înregistrării e la pct. 10 (fiecare operație a omului trece prin RPC cu `auth.uid()` și verificarea rolului).

## 4. Proveniența: neverificată implicit
`From` se poate falsifica: un mail „de la `…@eusmtp.ariba.com`” trece filtrul scriptului. Secretul dovedește doar că POST-ul vine de la script.
- Fiecare rând are `provenienta`: **`neverificata` implicit**; `indiciu_ok` / `indiciu_esuat` doar după verificarea de mai jos.
- **Ce se poate verifica:** scriptul transmite antetul `Authentication-Results` adăugat de serverul Gmail care a primit mailul (doar cel mai de sus,
  al domeniului de recepție, nu cele din mail). Funcția edge îl parsează strict: `indiciu_ok` = `dkim=pass` cu domeniul semnăturii (`header.d`)
  egal cu domeniul din `From` sau un părinte aprobat al lui, **și** `dmarc=pass`; orice `fail` / lipsă / format necunoscut = `indiciu_esuat` sau
  `neverificata`. Antetul brut se păstrează pentru om.
- E un **indiciu, nu o dovadă** (scriptul sau căsuța pot fi compromise). UI-ul afișează permanent pe detaliu: „Expeditor neverificat: verifică
  invitația direct în platformă, nu din linkurile mailului”. Pe `indiciu_ok` textul devine „Expeditor cu semnătură validă (indiciu)”.
- **Nicio decizie automată pe proveniență:** nu filtrează, nu ascunde, nu schimbă notificarea, nu leagă. Doar informează omul.

## 5. Secretul și plafoanele (dacă secretul ajunge la altcineva)
- **Privilegii minime:** funcția edge (`ofertare-invitatii-inbox`) verifică secretul în timp constant, apoi cheamă DOAR RPC-urile de ingestie
  (`ofertare_invitatie_inregistreaza`, `…_atasament`, `…_reconciliere`): `SECURITY DEFINER`, `SET search_path = public, pg_temp`, `REVOKE EXECUTE`
  de la `PUBLIC` / `anon` / `authenticated`, `GRANT` doar rolului serverului. Ele **doar inserează** rânduri `noua` și completează etapele propriului
  rând aflat în `in_curs`; nu pot schimba starea, termenul confirmat, legarea, nu pot șterge. Test de cod: funcția edge nu are `.from(` pe tabele.
- **Storage doar prin RPC:** calea fiecărui fișier o **alocă RPC-ul** (`<invitatie_id>/<nr>_<sha256>`), funcția edge urcă exact acolo cu `upsert: false`,
  iar RPC-ul înregistrează fișierul doar dacă obiectul există cu mărimea anunțată. Bucket privat, fără politici de scriere/citire pentru `authenticated`.
- **Plafon înainte de parsare:** cererile fără `Content-Length` sau peste plafon (pct. 6) sunt refuzate cu 413; citirea corpului numără octeții și se
  oprește la plafon (antetul poate minți).
- **Rată și volum:** în RPC, peste 30 de invitații/oră sau 200/zi și peste 500 MB/zi de fișiere → refuz 429 (mailul rămâne neetichetat în Gmail și e
  recuperat de reconciliere) + **o alertă pe zi** în clopoțelul owner-ului.
- **Detectarea injecțiilor:** reconcilierea zilnică (pct. 6) trimite lista id-urilor Gmail văzute în căsuță; un rând din ultimele 7 zile al cărui id
  nu e în listă devine `nereconciliat` + alertă. Un rând fabricat cu secretul furat iese la suprafață a doua zi.
- **Revocare / rotație** (procedura task #51): valoare nouă în Edge Secrets → antetul din Apps Script → verificare că vechea valoare e refuzată
  (test negativ, L10). La suspiciune: rotație imediată, rândurile din fereastra suspectă se marchează de owner `ignorata` cu motivul „injecție”
  (nu se șterg), fișierele lor se șterg doar după „da”-ul owner-ului.

## 6. Idempotență, etape, pierderi (nimic pierdut sau dublat tacit)
**Cheia:** `(sursa, sursa_id)` = contul-sursă (rolul căsuței, nu adresa) + **id-ul mesajului din Gmail**, dat de script. `Message-ID` se păstrează ca
dată (index fără unicitate), nu ca cheie: poate lipsi sau poate fi ales de expeditor. Pe rând se calculează `continut_sha256` (mailul brut).
- Aceeași cheie + același sha = **reluare**: RPC-ul întoarce `exista` + rândul + etapele lipsă (pct. de mai jos), fără nicio scriere nouă.
- Aceeași cheie + alt sha, sau același `Message-ID` cu alt conținut = **rând nou marcat `coliziune`** (cu trimitere la primul), vizibil în UI.
  Nimic nu se suprascrie. Un id ocupat de un atacator nu poate ascunde mailul real.
- **Concurență:** `UNIQUE (sursa, sursa_id, continut_sha256)` + `INSERT … ON CONFLICT DO NOTHING RETURNING`, apoi `SELECT` pe cheie (L04);
  rezultatul raportat e unul dintre `creat` / `exista` / `coliziune`.

**Etape pe rând** (coloane, nu presupuneri): `inregistrat` → `atasamente` (`in_curs` / `complet` / `partial`) → `notificat`.
- **Înregistrarea și notificarea sunt în ACELAȘI RPC** (o tranzacție, L02): nu există rând fără notificare sau notificare fără rând.
  Notificarea are cheia `invitatie:<id>:noua` (unică), deci o reluare nu o dublează.
- **Fișierele vin după rând**, câte o cerere pe fișier, pe calea alocată de RPC. Reluarea completează doar ce lipsește (cheia fișierului = nr + sha).
- **Răspunsuri distincte** (contrar tiparului vechi): `200 {ok, id, rezultat: creat | exista | coliziune, stare: complet}` doar când rândul există și
  toate etapele sunt făcute sau omise cu motiv scris; `202 {stare: in_curs, lipsesc: […]}` când mai sunt fișiere de urcat; `400` cerere invalidă,
  `401` secret, `413` peste plafon, `429` rată; `5xx` / timeout = **necunoscut** (L05): scriptul reia cu aceeași cheie, nu regenerează nimic.

**În script (la sursă):**
- Eticheta Gmail **`ERP/preluat`** se pune DOAR după un `200 … complet` pentru exact acel id Gmail. Altfel mailul rămâne neetichetat.
- Reîncercare cu backoff (10 min, 20, 40 … până la 6 h, contor per id Gmail); după 8 eșecuri primește `ERP/esuat` și rămâne pentru reconciliere.
- Cel mult 10 mailuri pe rulare, cele mai vechi întâi (plafonul de timp Apps Script).
- **Reconcilierea zilnică:** scriptul trimite lista id-urilor Gmail Ariba din ultimele 7 zile și pe cele fără `ERP/preluat` mai vechi de 1 h (doar
  id-uri, fără conținut). ERP-ul alertează în clopoțel pentru: mailuri nepreluate, rânduri `nereconciliat` (pct. 5), rânduri rămase `in_curs` peste
  1 h. Dacă **nu vine nicio reconciliere în 26 h**, cronul ERP alertează „scriptul nu mai raportează” (trigger oprit, secret greșit, cotă).

**Plafoane și ce se păstrează când se depășesc** (rândul există mereu):
- Prima cerere (înregistrarea) e mică: metadate + corpul text plafonat la 100.000 de caractere + **lista** fișierelor (nume, mărime, sha, tip),
  maximum 50 de intrări; cererea ≤ 1 MB.
- Fiecare fișier (atașament sau `.eml` original): ≤ 20 MB, total pe invitație ≤ 50 MB. Ce depășește **nu se urcă** și apare pe rând în `omise`
  (nume, mărime, motiv); corpul tăiat are `corp_trunchiat = true`.
- Originalul complet rămâne în Gmail: rândul păstrează id-ul Gmail, deci orice element omis se recuperează din sursă de un om.

## 7. Ce se creează (o tabelă principală, fără acțiuni automate)
`ofertare_invitatii_externe`: o înregistrare per mail primit (cheia din pct. 6).
- **Identitate:** `sursa`, `sursa_id`, `message_id`, `continut_sha256`, `primit_la`, `de_la`, `provenienta` + antetul brut, `platforma`
  (`ariba` / `seap` / `portal_client` / `alta`), `client` (din tabela de potrivire domeniu → client, editată de om; necunoscut = `null`).
- **Ce s-a citit, determinist:** `subiect` (plafonat), `tip` (`rfq` / `chestionar` / `eveniment` / `alt`, după tipare versionate), `eveniment_id`,
  `linkuri` (pct. 8), `termen` + `termen_text_sursa` + `termen_stare` (pct. 11).
- **Mailul:** corp text simplu (HTML transformat în text pe server, fără imagini, stiluri sau scripturi), fișierele din pct. 6 cu sha256, `omise`.
- **Starea și etapele:** `stare` (pct. 10), etapele din pct. 6, `coliziune`, `nereconciliat`, `versiune` (pentru CAS).
- Tabele auxiliare: `ofertare_invitatii_jurnal` (tranziții), gazdele aprobate (pct. 8), potrivirea domeniu → client / platformă, jurnalul reconcilierilor.

**În UI:** o filă „📨 Invitații externe” în Ofertare (lista + detaliul), cu butoanele „Leagă de licitație” / „Licitație nouă” / „Ignoră (motiv)”
și „Confirmă termenul”. Crearea licitației rămâne fluxul manual existent, precompletat.

## 8. Linkuri
- Linkurile se extrag din `href` (nu din textul afișat), se parsează cu `URL`, se păstrează DOAR dacă: schema `https`, fără userinfo (`user@`), port
  lipsă sau 443, iar hostname-ul normalizat (litere mici, fără punct final, IDN → punycode) e **egal exact** cu o gazdă din tabela de gazde aprobate.
  **Fără wildcard** (`*.ariba.com` dispare): gazdele exacte se aprobă de owner pe baza mailurilor reale („da” nr. 5).
- Restul rămân text simplu, neclicabil. ERP-ul nu deschide și nu urmează niciun link (deci nici redirecturi).
- În UI se afișează **destinația reală** (URL-ul complet, cu gazda evidențiată), lângă mesajul „Link extern, neverificat: te autentifici tu în
  platformă”. Linkul se deschide în fereastră nouă (`noopener noreferrer`), fără niciun token sau parametru adăugat de ERP.

## 9. Afișare, fișiere, notificare
- **Text:** tot ce vine din mail se afișează ca text escapat (fără `dangerouslySetInnerHTML`, fără HTML, fără încărcări externe). Caracterele de
  control și cele de inversare a direcției (bidi) se scot la salvare; lungimile sunt plafonate.
- **Fișiere:** descărcate doar prin URL semnat de 60 s, emis după verificarea accesului (pct. 10), cu nume curățat și
  `Content-Disposition: attachment` + tip `application/octet-stream`. Fără previzualizare în pagină (nici HTML/SVG/PDF), fără AI.
- **Notificarea din clopoțel = șablon fix**, doar cu câmpurile: platforma, tipul, termenul (sau „necunoscut”), proveniența și linkul spre
  invitație în ERP; subiectul doar **trunchiat la 80 de caractere și escapat**. Niciodată corpul, numele fișierelor sau fragmente din ele. Același
  plafon în payload, în jurnale și în previzualizarea clopoțelului; jurnalele funcției edge scriu doar id-uri și coduri.
- **Destinatari:** conturile cu acces Ofertare (`is_owner` sau intrarea exactă din `user_module_access`) **la momentul notificării**, prin rutare
  (`fn_notificari_ruteaza_ofertare` sau o rută dedicată fără canal extern, de verificat la PR1). Accesul retras ulterior închide și detaliul (RLS).

## 10. Autorizare și stări
| Operație | Cine | Cum |
|---|---|---|
| Înregistrare, fișiere, reconciliere | doar funcția edge cu secretul | RPC-urile de ingestie (pct. 5) |
| Citire listă / detaliu | owner sau acces Ofertare | RLS pe acces (nu `auth.uid() IS NOT NULL`); fără `INSERT/UPDATE/DELETE` direct pentru `authenticated` (L07) |
| Descărcare fișier | owner sau acces Ofertare | RPC / edge care verifică `auth.uid()` și emite URL-ul semnat |
| Confirmă / corectează termenul | owner, responsabil sau admin Ofertare (`fn_are_acces_ofertare` + rol) | RPC cu CAS pe `versiune` |
| Ignoră (motiv obligatoriu) / Verificată | idem | RPC cu CAS |
| Leagă de licitație existentă | idem + acces la acea licitație (L09) | RPC cu CAS |
| Licitație nouă precompletată | idem | fluxul manual existent; câmpurile precompletate marcate „din invitație, neconfirmat”, nimic salvat până la „Salvează”; legarea după salvare |
| Gazde aprobate, potriviri domeniu → client | doar owner | RPC owner-only, jurnalizat |
| Ștergere | nimeni din UI | doar owner, cu „da”, cu backup |

**Tranziții permise** (CHECK derivat din tabel, L20): `noua → verificata`; `noua | verificata → legata`; `noua | verificata → ignorata`;
`legata → verificata` (dezlegare, owner, motiv); `ignorata → verificata` (reactivare, motiv). Orice altceva = refuz.
**Audit:** fiecare tranziție scrie în `ofertare_invitatii_jurnal` (cine = `auth.uid()`, când, din → în, motiv, versiune) în același RPC.
**Concurență:** RPC-ul ia rândul `FOR UPDATE`, compară `versiune` cu cea văzută de om; diferit = conflict 409, UI-ul reîncarcă (L01).

## 11. Termene și alerte
- **Termenul citit** e doar propunere: se citesc numai formate neambigue (dată + oră + fus explicit), se convertesc în **Europe/Bucharest** și se
  afișează lângă `termen_text_sursa` (fragmentul exact din mail) și fusul original. Ambiguu sau lipsă = `termen_stare = necunoscut`, nu ghicit.
- **`termen_stare`:** `necunoscut` / `de_confirmat` / `confirmat` (doar de om, prin RPC).
- **Alerte în clopoțel** (cronul de alerte Ofertare existent):
  - invitațiile `noua` fără termen confirmat: **alertă zilnică** (zi lucrătoare, dimineața) până la confirmare sau ignorare;
  - un termen citit care cade în următoarele 3 zile lucrătoare: alertă imediat la înregistrare, chiar neconfirmat;
  - termen confirmat: T-3 și T-1 zile lucrătoare și în ziua termenului; termen trecut: o alertă „termen trecut” și eticheta „expirată” (derivată,
    nu tranziție).
- **Zile lucrătoare:** calendarul RO din `src/graficMotor/calendar.js` (sărbătorile legale); dacă alertele rulează în SQL, test de paritate pe
  același tabel de zile (L19).
- **Cron ratat:** fiecare alertă are cheia (invitație, tip, data-țintă); fiecare rulare emite tot ce e scadent și neemis, deci o rulare ratată se
  recuperează la următoarea, fără dubluri.

## 12. Extinderea la alte platforme
Modelul e același; se schimbă doar adaptorul de intrare și tiparele de citire (date versionate, nu cod per client):
- **SEAP:** anunțurile vin deja prin veghea SEAP (`ofertare-seap-veghe`). Mailurile SEAP se pot înregistra ca invitații `seap`; potrivirea exactă
  pe `noticeDocumentCode` devine **doar SUGESTIE** („pare licitația X”) — legarea o face un om, cu butonul obișnuit și aceleași verificări.
- **Clienți cu portaluri proprii (transport gaze, producător de gaze):** filtru pe domeniul expeditorului + tipare de subiect; aceeași tabelă,
  `platforma = portal_client` + clientul din potrivirea domeniu → client, aceleași gazde aprobate exact.

## 13. Ce cere „da”-ul owner-ului (fiecare separat)
1. **Poarta automatizării** din pct. 3: înregistrarea automată (rând `noua` + fișiere + notificarea în clopoțel), cu perimetrul scris acolo.
2. **Varianta de intrare** (recomandat C) și criteriul de trecere la A din pct. 2.
3. **Mailul intern de semnalare** — OPRIT în v1; pornirea lui = decizie separată, ulterioară.
4. **Destinatarii notificărilor** (conturile cu acces Ofertare) și rolurile care pot face tranzițiile din pct. 10.
5. **Gazdele aprobate** pentru linkuri și **potrivirile** domeniu → client / platformă (valorile inițiale).
6. **Schema:** tabelele, RLS, RPC-urile și drepturile lor, bucketul privat și regulile lui; migrare cu revenire, probă pe clonă (apply → rollback →
   re-apply); apoi **aplicarea** ei, separat.
7. **Funcția edge** `ofertare-invitatii-inbox` și **deploy-ul** ei.
8. **Cronul / alertele** (termene, reconciliere, „scriptul nu mai raportează”, plafoane).
9. **Secretul de intrare** și procedura de rotație (task #51).
10. **Modificarea Apps Script-ului** (#196), versionată în repo, și **activarea** ei (pornirea triggerului).
11. **Orice backfill** (mailuri Ariba mai vechi de pornire) sau altă scriere pe date reale: separat, cu previzualizare.

La fiecare „da” care pornește ceva automat, **fișa a–e** (pct. 7 din CLAUDE.md) se trece în **ambele registre**: `registru_automatizari` și
`public.automatizari` (numele secretelor, niciodată valori).

## 14. Livrare propusă (după aprobare)
PR1 = schema + RPC + RLS + Storage (migrare neaplicată, probă pe clonă) → PR2 = funcția edge + scriptul versionat + teste (fără deploy) →
PR3 = fila din UI + alertele → aplicare, deploy și activarea scriptului, fiecare cu „da”-ul lui. Review Jakarinos pe fiecare PR.

## Anexa: răspunsul la review-ul Jakarinos r1
| nr | constatare | rezolvată în |
|---:|---|---|
| 1 | Poarta pentru scrierea automată | pct. 3 (perimetru exact) + „da” nr. 1 (pct. 13) |
| 2 | Expeditorul nu e dovedit | pct. 4 (`neverificata` implicit, indiciu DKIM/DMARC, avertisment, nicio decizie automată) |
| 3 | Secret compromis | pct. 5 (privilegii RPC, Storage prin RPC, plafon înainte de parsare, rată/volum, detectare, rotație, curățare) |
| 4 | `UNIQUE(message_id)` insuficient | pct. 6 (cheia id Gmail + sha, `Message-ID` ca dată, coliziune = rând nou, ON CONFLICT) |
| 5 | Eșec parțial | pct. 6 (etape, rând + notificare atomic, fișiere pe căi alocate, reluare pe ce lipsește) |
| 6 | Pierderi la sursă | pct. 6 (eticheta doar după succes, răspunsuri distincte, backoff, reconciliere zilnică, alarma de 26 h) |
| 7 | Trunchiere și original | pct. 6 (plafoane exacte, `omise`, originalul în Gmail, rândul există mereu) |
| 8 | Lista albă de linkuri | pct. 8 (https, normalizare, egalitate exactă, fără wildcard, destinația reală) |
| 9 | Afișare și fișiere | pct. 9 (escapare, fără bidi/control, URL semnat scurt, `attachment`) |
| 10 | Mailul intern vs pct. 10 | pct. 3 (OPRIT în v1) + „da” nr. 3 |
| 11 | Text extern în notificări | pct. 9 (șablon fix, subiect trunchiat/escapat, jurnale fără conținut, acces curent) |
| 12 | Termene | pct. 11 (text-sursă, fus, alertă zilnică fără termen confirmat, termen aproape, trecut, zile lucrătoare, recuperarea cronului) |
| 13 | Legarea automată SEAP | pct. 12 (doar sugestie, legare de om) |
| 14 | Autorizare și stări | pct. 10 (tabel operații, tranziții, audit, CAS, precompletare neconfirmată) |
| 15 | Lista „da”-urilor | pct. 13 (11 decizii separate, fișa a–e în ambele registre) |
| 16 | Justificarea lui C | pct. 2 (comparație A/B/C, criteriul de trecere la A, ce nu preluăm din tiparul vechi) |

**Rămân deschise, de lămurit la PR1/PR2 (nu schimbă proiectarea):** dacă ruta de notificări existentă are și canal extern (altfel rută dedicată);
gazdele Ariba exacte și formatul real al antetului `Authentication-Results` din căsuța-sursă, verificate pe mailuri reale; valorile plafoanelor
(30/oră, 200/zi, 20/50 MB) se pot ajusta de owner după primele săptămâni.
