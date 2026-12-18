# Transfer de motorină între rezervoare (A156, varianta B)

**Stadiu:** cod pregătit, **migrarea NEAPLICATĂ** (`supabase/migrations/20270230a_logistica_transfer_rezervor.sql`). Aplicarea, merge-ul și
corectura istorică se fac separat, după review și cu „da”-ul owner-ului.

## De ce

Oscar 2 arată un stoc negativ mare pentru că motorina mutată din Oscar 1 în Oscar 2 n-a fost înregistrată nicăieri (Oscar 1 are o diferență
neexplicată pe măsură). Lipsea operația: **ieșire din rezervorul sursă + intrare în rezervorul destinație + aviz intern de transfer**, într-un
singur pas, cu posibilitate de anulare. Corectura istorică se va face **prin această operație**, cu cantitățile confirmate de Logistică
(nu face parte din această livrare).

## Contractul (decis)

| Regulă | Cum |
|---|---|
| Atomic | Un singur RPC scrie registrul, contorul avizului și stocul ambelor rezervoare (L02). |
| Drept | `public.fn_logistica_alocari_poate_scrie()` în ambele RPC-uri: owner, sau `logistica` / `logistica.active` cu nivel admin / editor. Identitatea = `auth.uid()` (L08). |
| Aviz | `TR-<an>-<nr>`, numărul cu minim 4 cifre (`TR-2026-0001`, …, `TR-2026-10000`), dintr-un contor pe an blocat `FOR UPDATE`; index unic pe număr și pe (an, număr). Anul = anul **datei transferului** (corecturile datate în anul trecut primesc numărul anului trecut). |
| Stoc insuficient | Refuz (`STOC_INSUFICIENT`), cu excepția unui motiv scris (3–300 caractere, spațiile de la capete nu contează), păstrat pe rând (`motiv_stoc`). |
| Stoc necunoscut | `stoc_curent_litri` NULL = necunoscut, nu 0: refuz (`STOC_NECUNOSCUT`) fără motiv; cu motiv, stocul rămâne necunoscut (NULL − q = NULL). Destinația necunoscută rămâne necunoscută. |
| Idempotență | `p_cheie uuid`, unică. Aceeași cheie + același conținut (sursă, destinație, cantitate, dată, observații, motiv, cont) = rândul existent (`deja: true`); aceeași cheie + alt conținut = refuz `CHEIE_ALTA` (L04). |
| Anulare | Inversează ambele stocuri, păstrează rândul (`anulat_la`, `anulat_de`, `motiv_anulare` obligatoriu, `cheie_anulare`); a doua anulare = refuz `DEJA_ANULAT`; retrimiterea aceleiași anulări (aceeași cheie, același motiv, același cont) = rezultatul existent. Destinația poate coborî sub zero: anularea nu se blochează, ecranul cere confirmare. |
| Capacitate | Doar semnalată (ecranul avertizează înainte, RPC-ul întoarce `depaseste_capacitate`), nu refuzată. |
| Rezervoare | Doar între rezervoare proprii (`tip = 'rezervor_propriu'`) și active, diferite. Ștergerea unui rezervor cu transferuri e refuzată de cheia străină (istoricul rămâne). |
| Limite | Cantitate în (0, 200.000] L, cel mult 2 zecimale (stocul are 2 zecimale: altfel s-ar rotunji în tăcere). Data între 01.01.2020 și azi (ziua din România). Observații ≤ 500 caractere. |
| Refuzuri | `RAISE` cu SQLSTATE `PT400` / `PT404` / `PT409` → PostgREST le dă ca HTTP 400 / 404 / 409 = refuz cert, nimic scris; mesajul = codul, indiciul (`hint`) = textul pentru om. Lipsa dreptului = 42501. |

### Obiectele migrării

- `public.logistica_transferuri_rezervor` — registrul (cheie, aviz, rezervoare, cantitate, dată, observații, motiv de stoc, stocurile de dinainte,
  cine / când, anularea). RLS: citire pentru conturile logate (`auth.uid() IS NOT NULL`), ca rezervoarele; **niciun drept de scriere directă** (nici
  pentru `authenticated`, nici pentru `service_role`): scrie doar RPC-ul.
- `public.logistica_transferuri_rezervor_contor` — contorul pe an; nicio citire / scriere pentru clienți.
- `public.fn_logistica_transfer_rezervor(p_cheie, p_sursa, p_destinatie, p_cantitate, p_data, p_observatii, p_motiv_stoc)` și
  `public.fn_logistica_transfer_rezervor_anuleaza(p_transfer, p_cheie, p_motiv)` — `SECURITY DEFINER`, `search_path = public, pg_temp`,
  `EXECUTE` doar pentru `authenticated` (scos de la PUBLIC, anon, service_role).
- `v_rezervor_consistenta` — vezi mai jos.

## Ordinea lock-urilor (problema 1 din analiză, doar cât privește transferul)

Aceeași în transfer și în anulare (L06):

1. **advisory** pe cheia intenției (transfer) / pe id-ul transferului, apoi pe **cheia anulării** (anulare) — așteaptă, dar fără niciun
   rezervor ținut. Fără advisory-ul cheii de anulare, două anulări pe transferuri diferite cu aceeași cheie ar fi așteptat pe indexul unic
   ținând rezervoarele (review r1);
2. doar transferul: rândul **contorului** anului, `FOR UPDATE` — așteaptă, dar fără niciun rezervor ținut;
3. **cele două rezervoare, în ordinea id-ului, `FOR UPDATE NOWAIT`** — un rezervor ocupat = refuz imediat `REZERVOR_OCUPAT` („încearcă din nou”);
4. scrierile, doar pe rândurile deja blocate (cheia străină a registrului ia `KEY SHARE` pe rezervoarele deja ale noastre); la anulare, rândul
   transferului (blocat doar de anulări, serializate la pasul 1).

Deci **un transfer nu așteaptă niciodată ținând un rezervor**. Trigger-ele existente NU se schimbă în această livrare.

**Interacțiunea reziduală cu trigger-ele existente.** `update_stoc_rezervor()` (alimentări) și `fn_cesiune_update_stoc_rezervor()` (cesiuni), la
UPDATE cu schimbarea rezervorului, blochează întâi rezervorul vechi, apoi pe cel nou, fără ordonare și **așteptând**. Față de transfer:
(i) dacă trigger-ul ține deja rezervoarele, transferul refuză imediat (NOWAIT) — fără deadlock; (ii) dacă transferul ține rezervoarele, trigger-ul
așteaptă până la COMMIT-ul transferului (transferul nu cere nimic de la el) — fără deadlock. Ce rămâne: două reatribuiri de alimentări / cesiuni în
sens opus pot intra în deadlock **între ele** (preexistent, PostgreSQL anulează una); nu e introdus și nici rezolvat aici. Proba pe clonă
(`scripts/probe/proba_20270230a_transfer_rezervor.sh`, pasul 4d) arată ambele sensuri cu trigger-ul real.

## View-urile

- `v_rezervor_consistenta` — **singurul schimbat**: `delta_calc` și `delta_neexplicat_baseline` includ transferurile **neanulate**
  (+ cantitatea pe destinație, − cantitatea pe sursă). Aceleași 11 coloane, aceleași nume / tipuri / ordine; `total_achizitii_istoric` și
  `total_alimentari_istoric` NU includ transferuri. `security_invoker = on`, proprietarul și drepturile păstrate.
  - Preflight: md5 al `pg_get_viewdef(oid, true)` = `5c058f5aa1417af9a3b500279151b7c0` (extrasul din producție 18.12.2026), cu
    `security_invoker`, verificat **sub lock** (`ALTER VIEW … OWNER TO postgres` = ACCESS EXCLUSIVE doar pe view; `LOCK TABLE` pe un view ar bloca
    recursiv și tabelele lui, inclusiv alimentările).
  - Definiția nouă: md5 `bf310f940c0606be43ab5baac45355c6`, calculat pe PostgreSQL 17.5 (PGlite), unde textul extras al definiției vechi dă exact
    md5-ul din producție (același deparser). Migrarea verifică după aplicare conținutul (transferurile neanulate în delta, coloanele); revenirea
    cere exact acest md5, iar proba pe clonă îl reverifică.
- `v_oscar_inchidere_zi` — nu se schimbă: compară alimentările raportate cu contorul PIUSI, nu face bilanțul rezervorului; transferul nu e alimentare.
  Dacă un transfer e contorizat fizic de PIUSI, e un caz de reconciliere de investigat separat.
- `v_activitate_logistica_zilnica` — nu se schimbă: numără acțiuni și litri ai unor operații distincte, nu soldul.
- `v_alimentari_dubluri_oscar` — nu se schimbă: dubluri de alimentări; transferul nu e alimentare.
- `v_audit_rompetrol_lunar` — nu se schimbă: auditul alimentărilor Rompetrol.
- `v_audit_split_detail` — nu se schimbă: alimentări și cesiuni pentru audit; transferul intern nu e niciuna.
- `v_qr_reconciliere_lunara` — nu se schimbă: compară sursele QR cu alimentările efective.

## Ecranul (Logistică → Active, lângă cardurile rezervoarelor)

Butonul **„⇄ Transfer între rezervoare”** deschide fereastra (`src/logisticaTransfer/TransferRezervoareModal.jsx`, logica pură în
`src/lib/transferRezervoare.js`):

- formularul (doar pentru cine are drept de scriere): sursă, destinație (rezervoarele proprii active, cu stocul), litri, data (implicit azi, România),
  observații; câmpul **Motiv** apare când stocul sursei e mai mic decât cantitatea sau necunoscut (și după refuzul serverului); previzualizarea
  stocurilor după transfer și avertismentul de capacitate; confirmare înainte de trimitere;
- lista transferurilor (toate, citire completă pe keyset, cele mai noi întâi), cu „Anulează” (motiv obligatoriu, confirmare dacă destinația coboară
  sub zero); rândurile anulate rămân, tăiate, cu cine / de ce.
- **Rezultat necunoscut (L05):** cheia formularului se schimbă DOAR după un rezultat dovedit (răspuns valid sau rândul găsit pe server) sau la
  „Renunță”. Înainte de trimitere cererea intră într-un registru local al browserului (o intrare pe cheie, verificată la scriere; dacă nu se poate
  scrie, cererea **nu** pleacă). Succes = status 2xx + forma completă a răspunsului (id, număr aviz, „deja”); orice altceva (rețea, 5xx, 408,
  răspuns incomplet) = necunoscut: cererea e marcată **nelămurită** și se caută cheia pe server — găsită și identică = salvat; negăsită = rămâne,
  cu „Verifică din nou” / „Retrimite aceeași cerere” / „Continuă în formular” (modificare cu aceeași cheie: serverul refuză dublura) /
  „Renunță” (cu avertisment). O cerere nelămurită iese din registru **doar** când e găsită pe server sau la „Renunță”: refuzul unei retrimiteri
  dovedește doar că acel apel n-a scris, nu că originalul nu mai ajunge (review r1). Cât există o cerere nelămurită cu altă cheie decât formularul,
  formularul e blocat. Tot ce rămâne în registru după o reîncărcare e tratat ca nelămurit și se verifică pe server. Verificările aceleiași chei au
  număr de ordine: doar cea mai nouă își aplică rezultatul (un răspuns întârziat nu golește un formular nou).

## În afara acestei livrări (de decis separat de owner)

1. **Problema 2:** `update_stoc_achizitie()` aplică diferența doar pe `NEW.rezervor_id` la UPDATE; dacă rezervorul unei achiziții se schimbă,
   rezervorul vechi nu e corectat. Preexistent.
2. **Problema 3:** `fn_cesiune_update_stoc_rezervor()` scade cesiunile din stoc, dar `v_rezervor_consistenta` nu le include: diferența
   neexplicată poate rămâne nenulă și după transferuri corecte — nu e automat o eroare de transfer.
3. **Problema 4 (rest):** politica pentru stocul necunoscut e decisă aici doar pentru transfer și anulare; în alte căi (alimentări, cesiuni) NULL
   se tratează diferit (unele trigger-e îl fac 0). Nedecis.
4. Deadlock-ul preexistent dintre două reatribuiri de alimentări / cesiuni în sens opus (vezi mai sus).
5. Corectura istorică Oscar 1 → Oscar 2: prin acest RPC, cu cantitățile confirmate de Logistică, după aplicarea migrării.

## Probe

- `node scripts/pglite/test_logistica_transfer_rezervor_local.mjs` — PostgreSQL 17.5 local (PGlite), `postgres` fără superuser ca proprietar,
  apeluri ca rolul `authenticated` cu JWT: validatorul runnerului, md5-ul vechi reprodus, refuzurile de preflight, lock-ul doar pe view, toate
  ramurile transferului și anulării, view-ul (delta calculată independent), drepturile, GATE 0e, revenirea (refuz cu date, stare identică după
  revenire, reaplicare), 23 de mutanți prinși.
- `src/transferRezervorMigrare.test.js` — verificări statice (gărzi, ordinea lock-urilor, drepturi, paritatea codurilor și limitelor JS ↔ SQL).
- `src/lib/transferRezervoare.test.js`, `src/logisticaTransfer/TransferRezervoareModal.test.jsx` — logica și ecranul (client fals).
- `scripts/probe/proba_20270230a_transfer_rezervor.sh` — **pe clonă** (o rulează sesiunea de coordonare): aplicare prin runner, cazuri ca utilizator
  real, concurență cu sesiuni ținute deschise de o „poartă” a orchestratorului până după observații (PID-ul care blochează verificat, `wait` pe PID):
  NOWAIT, aceeași cheie, chei diferite, trigger-ul vechi în ambele sensuri, două anulări cu aceeași cheie; revenire refuzată cu date → revenire →
  reaplicare → revenire; clona curată la final.

## Istoric

- 18.12.2026 — A156 varianta B: registru + contor + 2 RPC-uri + `v_rezervor_consistenta` + ecran (migrarea neaplicată).
- 18.12.2026 — r2 după review-ul r1: anularea serializează cheia anulării înaintea rezervoarelor; ecranul nu mai scoate din registru o cerere
  nelămurită la refuzul unei retrimiteri, validează forma completă a răspunsului, ignoră verificările întârziate; proba pe clonă cu porți.
