# Portal angajat - FAZA 1d: raport (ecranul angajatului: activare + intrare în /m)

Autor: Rocky (redari@), 20.12.2026. Brief: `rocky_portal_f1d.md`. Specificația: `docs/HR/PORTAL_ANGAJAT_SPEC.md` v7 §5 (login B / C), §2.5 (sesiunea de
15 minute). Contractul: edge-ul `portal-acces` (`supabase/functions/_shared/portalAcces.mjs`) + migrarea `20270306b` (F1c). Stare: **PR draft, nimic
deployat, nicio migrare, niciun edge nou, nicio cheie / secret, niciun SMS, hook-ul Auth NEACTIVAT, nicio schimbare de drepturi.**

Depinde de nimic (F1a + F1b + F1c sunt pe main). **Deployabil inert**: fără edge-ul `portal-acces` publicat și fără hook, ecranul nu apare nimănui
care nu are deja un angajat activat pe telefon (adică nimănui); `/m` cu sesiune ERP rămâne exact ca azi.

## 1. Fișiere

| Fișier | Ce face |
|---|---|
| `src/portal/portalIntrareLogica.js` (nou) | Logica pură: numele / telefonul / forma codului / PIN slab fără fișă (aceleași reguli ca SQL), cheia de dispozitiv (CSPRNG), dispozitivele de pe telefon (localStorage), corpurile cererilor, clasificarea răspunsului edge, apelul edge (fetch), erorile de sesiune, termenul de 15 minute, codul din adresa QR, textele ecranului. |
| `src/portal/portalClient.js` (nou) | Sesiunea AL PORTALULUI (una NOUĂ la fiecare intrare), separată de clientul ERP: supabase-js cu opțiunea `accessToken` (fără modulul Auth), tokenul de acces într-o singură variabilă golită sincron la dezafectare; revocarea (inchide + logout, cu termen); aceeași gardă de cereri ca ERP-ul. |
| `src/portal/PortalIntrare.jsx` (nou) | Ecranele: activare (C; B ascunsă), „Cine intră?” (telefon comun), PIN, portalul (PortalAngajat din F1b) cu minutele rămase; monitorul sesiunii; ieșirea. |
| `src/portal/PortalPagina.jsx` (nou) | Ambalajul cu dependențele reale (client, edge, localStorage, codul din QR). |
| `src/App.jsx` | `RutaMobil` (`/m`) și `RutaPortal` (`/portal`, public). |
| `src/AppMobilManageri.jsx` | Un cont teren ajuns cu sesiune ERP primește ecranul de intrare al portalului (PIN + sesiunea F1c), nu datele direct. |
| `src/main.jsx` | `preiaCodDinAdresa` ÎNAINTEA `Sentry.init`. |
| `src/portal/hrConturiLogica.js` (+ test) | QR-ul HR pune codul în fragment: `/portal#cod=…` (nu pleacă la server, în jurnalele de acces sau în Referer). |
| `src/portal/portalIntrare.test.js` (nou) | Logica + statice (vitest). |
| `src/portal/PortalIntrare.dom.test.jsx` (nou) | Ecranul real în jsdom (15 fluxuri). |
| `scripts/pglite/test_portal_f1d_paritate.mjs` (nou) | Paritatea cu funcțiile SQL din migrare, pe PGlite. |
| `src/concediiF1b.test.js` | Aserțiunea statică pentru ramura teren din `/m` actualizată (PortalPagina în loc de PortalAngajat direct). |

## 2. Fluxurile

**Activare (prima dată pe telefon, calea C, cea din pilot)**: `/portal` (din QR: camera telefonului deschide `…/portal#cod=<24>`, codul se preia și se
șterge din adresă înaintea telemetriei; sau codul de pe hârtie tastat `XXXXX-XXXXX`). Câmpuri: numele, codul, PIN-ul de 6 cifre de două ori.
Refuz local (nimic trimis): nume dintr-un cuvânt, cod greșit (lungime, litere O / I / L, cifre 0 / 1), PIN slab (aceeași cifră, secvențe +1 / -1 cu
trecere 9 -> 0, ababab, abcabc, aabbcc), PIN-uri diferite, telefon care nu poate păstra activarea (localStorage indisponibil / mod privat). Cheia de
dispozitiv: `crypto.getRandomValues(32 octeți)` în hex, generată o dată pe ecran și REFOLOSITĂ la reîncercare după un rezultat necunoscut (L05).
`POST {actiune:'activare', nume, telefon:null, cod, cheie, pin}`. La `ok`: `[{dispozitiv_id, cheie, nume}]` în localStorage (scriere verificată
după), apoi ecranul PIN (fără sesiune ERP: mutare pe `/m`). Refuzul uniform: „Date sau cod invalide…”; `pin_slab` / `dispozitive_maxim` cu
mesajul lor (serverul le dă doar după un cod valid); `temporar` / rețea: „Nu știm dacă activarea a reușit…”; edge oprit: „Portalul nu este încă pornit”.

**Intrare (la fiecare deschidere)**: un singur nume pe telefon -> direct PIN; mai multe -> „Cine intră?” (doar numele; fără cheie / PIN / id).
`POST {actiune:'login', dispozitiv_id, cheie, nume, pin}` -> la `ok` (formă verificată: tokenuri nevide, tichet hex64, `expira_la` validă):
tokenul de acces instalat într-o sesiune NOUĂ a portalului (memorie; `refresh_token` aruncat) -> `fn_portal_sesiune_porneste(p_tichet)` (cu termen)
-> abia apoi PortalAngajat. Rezultat necunoscut la pornire = întrebare `fn_portal_sesiune_stare` (tichetul e de unică folosință: nu se retrimite
orb); refuz cert sau necunoscut -> sesiunea dezafectată sincron + revocată în fundal (inchide + logout GoTrue `scope=local`).
Refuzul: „PIN greșit sau acces oprit…”; după 5 refuzuri la rând pe același dispozitiv: „Prea multe încercări…” (blocarea o face serverul).

**Sesiunea de 15 minute**: termenul local = ora telefonului la trimiterea PIN-ului + 15 min (diferență, nu oră absolută: serverul pornește cele 15
minute după primire, deci termenul local nu-l depășește pe al serverului; ceasul greșit al telefonului nu contează); verificare locală la 30 s, la
expirarea exactă (setTimeout) și la revenirea în pagină (`visibilitychange`); verificarea serverului (`fn_portal_sesiune_stare`) la 60 s: doar un
refuz cert (42501 / 401 / 403 / FARA_SESIUNE) închide, rețeaua căzută = necunoscut. Expirarea / „Ieșire” = portalul dispare și tokenul e golit
imediat, apoi revocarea în fundal (`fn_portal_sesiune_inchide` + logout `scope=local`, cu termen) -> PIN pe același nume. Reîncărcarea paginii =
PIN din nou (sesiunea nu e nicăieri în afara memoriei).

**Rutare**: `/m` CU sesiune ERP = neschimbat (`ProtectedRoute` + `AppMobilManageri`); `/m` FĂRĂ sesiune ERP și cu un angajat activat pe telefon =
ecranul portalului; fără sesiune și fără angajat = `/login` (ca azi); `/portal` = public, merge mereu (și pe un telefon pe care e logat un cont ERP).
Nicio cheie de modul nouă, niciun `user_module_access`, `ProtectedRoute` neatins.

## 3. Rezultate

| Ce | Rezultat |
|---|---|
| `src/portal/portalIntrare.test.js` (logică + statice) | 41 / 41 |
| `src/portal/portalClient.test.js` (SDK-ul real, transport fals: token golit, fără modul Auth, revocare 503 / agățată) | 6 / 6 |
| `src/portal/PortalIntrare.dom.test.jsx` (jsdom 24, ecranul real: activare corp exact, refuz uniform, aceeași cheie la reîncercare, cheie nouă la cod nou, pin_slab / maxim / edge oprit, validări fără trimitere, cod numeric valid, omonimi + plafon, cod din QR, intrare pe client nou setSession -> porneste -> portal, 5 refuzuri, temporar, tichet refuzat, pornire necunoscută lămurită, expirare cu ceas fals, ceas dat înapoi, verificarea serverului la revenire și la minut, ieșire, revocare agățată, revocare 503, demontare în timpul pornirii, pornire agățată, telefon comun + scoaterea unui nume, calea B; consola spionată: niciun PIN / cheie / tichet / token / id) | 23 / 23 |
| Fișierele atinse (concediiF1b, hrConturiLogica, portalAcces edge, PortalFormulare, HrConturiPortal, UscareMobil, devizTinte + cele trei de mai sus) | 248 / 248 |
| Suita completă vitest (cu jsdom, pe r2) | 12.623 trec, 9 sărite; 1 fișier pică DOAR local: `scripts/noduri_cuplare_import_sql.test.js` (shebang + CRLF pe Windows, cunoscut, trece pe CI) |
| Paritatea PGlite 17.5 (funcțiile luate VERBATIM din 20270306b) | 11 OK / 0 NU: toate 1.000.000 de PIN-uri (+ forme greșite), 20.028 de nume, 20.020 de telefoane, 30.018 coduri (forma + normalizarea), validatorul efectiv al ecranului pe 35.018 coduri, expresia codului identică, forma cheii (64 hex) acceptată de server |
| Mutanții parității (`scripts/pglite/test_portal_f1d_mutanti.cjs`) | 7 / 7 prinși, fiecare pe linia lui (PIN aabbcc, trecerea 9 -> 0, 0040, sedila, un cuvânt, validatorul, litera I) |
| `npx vite build` | OK |
| Verificare vizuală locală (Edge, 390 x 844, build cu adresă Supabase INEXISTENTĂ, rețea blocată în afara localhost) | `/portal#cod=…` -> adresa curățată la încărcare, codul precompletat; activarea fără rețea -> „Nu știm dacă activarea a reușit”; `/m` cu 2 nume -> „Cine intră?” -> PIN -> fără rețea „Nu am putut verifica”; `/m` fără angajat -> `/login`; zero erori în pagină |

**Nu s-a putut rula**: edge-ul real (nepublicat), hook-ul (neactivat), un login cap-coadă pe GoTrue (cere edge + hook + cont teren de test);
deci `setSession` + `session_id` în JWT + `fn_portal_sesiune_porneste` sunt probate doar cu clientul fals. Primul test real = Faza 2 din
PILOT_PLAN (contul de test teren), după publicarea edge-ului și activarea hook-ului.

## 4. Deviații / interpretări (de confirmat)

1. **Cheia de dispozitiv în HEX, nu base64url** (brief): serverul cere `^[0-9a-f]{64}$` (`fn_portal_login`, `fn_portal_activare_confirma`);
   aceiași 32 de octeți din CSPRNG.
2. **Telefonul se cere DOAR pe calea B (SMS)**. Pe calea C (pilot) activarea = nume + cod + PIN: contractul C nu cere telefonul, iar cerut ar
   adăuga doar un mod de eșec când numărul din fișă diferă.
3. **Calea B (SMS) e implementată, dar ascunsă** (`SMS_ACTIV = false`, ca `CREARE_ACTIVA` din ecranul HR): SMS-ul e NO-OP și comutatorul din BD
   e oprit; pornirea = „da” separat.
4. **Fără scanner QR în pagină** (ar cere o librărie sau BarcodeDetector): camera telefonului deschide adresa din QR, iar pagina preia codul.
5. **QR-ul HR: codul în fragment** (`/portal#cod=`), nu în query; `?cod=` rămâne acceptat.
6. **Activare cu rezultat necunoscut, dispozitiv creat pe server**: `dispozitiv_id` nu se poate recupera fără o schimbare în BD / edge (un răspuns
   idempotent pe aceeași cheie) - **NU am schimbat nimic** (interzis); mesajul spune „cere un cod nou de la HR”, iar HR revocă dispozitivul rămas.
   Propunere pentru o fază ulterioară (cu „da”): la `cheie_folosita` pe același cont + același cod, serverul să întoarcă `dispozitiv_id`.
7. **Un cont teren ajuns în `/m` cu sesiune ERP** (azi nu există: fără hook nu se emite rolul teren) primește ecranul de intrare al portalului în loc de
   PortalAngajat direct (care oricum ar primi 42501 fără sesiunea de portal F1c).
8. **Telefon pe care e logat un cont ERP**: `/m` arată în continuare launcher-ul ERP (comportamentul de azi); angajații de pe acel telefon intră prin `/portal`.
9. **PIN în câmp `password`**: pe un telefon comun, browserul poate oferi „salvează parola”; riscul rămâne (de spus la instruirea pilotului: „Niciodată”).
10. **„Prea multe încercări”** se afișează după 5 refuzuri la rând numărate pe telefon (serverul nu deosebește blocarea de PIN-ul greșit: răspuns uniform).

## 5. Regulile L01-L25

- L01-L03, L06, L14-L16: n/a (fără SQL / RPC / migrări; ecranul nu scrie în BD decât prin RPC-urile F1c existente).
- L04: activarea = o intenție cu cheia de dispozitiv generată o dată pe ecran (`cheieRef`), refolosită la reîncercare; nouă doar după succes.
- L05: `temporar` / rețea / 5xx / corp ilizibil = necunoscut (`clasificaRaspuns`), nu refuz; cheia NU se regenerează; pornirea necunoscută se
  lămurește cu `fn_portal_sesiune_stare`, tichetul nu se retrimite orb; verificarea de la minut închide doar la refuz cert (test „rețeaua căzută NU închide”).
- L07: drepturile rămân în BD (rolul teren + `fn_portal_sesiune_valida`); ecranul nu citește tabele (test static: fără `.from(`).
- L08: identitatea vine din sesiune (`auth.uid()` + `session_id` în BD); ecranul nu trimite niciodată employee_id / uid ca identitate.
- L09: n/a (ținte doar prin RPC-urile F1b / F1c, verificate în BD).
- L10: PIN-ul nu e telefonul / data nașterii (refuz local + `pin_slab` de la server); fără secrete în cod (doar cheia publică din mediu);
  PIN / cheie / tichet / tokenuri niciodată în consolă, URL, Sentry, localStorage (cu excepția cheii de dispozitiv, cerută) - teste statice + consola spionată.
- L11-L13: regex-urile ancorate `^…$` (cod, telefon, cheie, uuid), cu test pozitiv + negativ și paritate pe PGlite.
- L17: termenul de 15 min = diferență pe ceasul telefonului de la trimitere (nu oră absolută); zile n/a.
- L18: eroare ≠ gol: localStorage indisponibil = nimic trimis; intrările stricate numărate și afișate; refuz ≠ necunoscut.
- L19: regulile dublate (nume, telefon, PIN slab, cod) au test de paritate pe PGlite cu funcțiile SQL verbatim.
- L20: căile legitime testate (activare, intrare, telefon comun, ieșire, expirare, reîncercare); `scoate numele` doar local, cu confirmare.
- L21, L22: n/a (fără AI). L23: n/a (fără liste paginate noi).
- L24: generația acțiunii (`genRef`) + montat (`viuRef`) verificate după fiecare `await`; o singură acțiune în zbor (`busy`); timerele oprite la
  demontare și la schimbarea sesiunii; la ieșire / demontare clientul autentificat (și cel al intrării în curs) e abandonat, revocarea în fundal.
- L25: așteptările din spec / contract (scrise de mână); ecranul real în jsdom; paritatea pe funcțiile SQL reale; timere false pentru verificarea de la minut.

## 6. Review Jakarinos

| Runda | Verdict | Esențial |
|---|---|---|
| r1 | NO-GO (0 / 2 / 4) | P1: ieșirea / expirarea așteptau rețeaua înainte să ascundă portalul; `signOut` local eșuat (503) lăsa sesiunea în client, iar demontarea în timpul pornirii nu curăța. P2: ceasul dat înapoi prelungea afișarea + la revenire nu se întreba serverul; coduri HR numai din cifre refuzate local; omonimii de pe același telefon se suprascriau și plafonul elimina tacit; după „cere cod nou” se refolosea cheia deja înregistrată. Deciziile D1, D2, D3, D5, D6 acceptate; D4 = limitare acceptată |
| r2 | NO-GO (0 / 1 / 1) | r1: P1-1, P2-3..P2-6 închise; P1-2 parțial. P1: clientul abandonat păstra în SDK (modulul Auth, ascultător visibilitychange) sesiunea după un logout 503. P2: pornirea (`setSession` / `_porneste` / `_stare`) fără termen putea bloca ecranul PIN |
| r3 | **GO (0 / 0 / 0)** | r2 P1-1 și P2-1 închise (verificat cu SDK 2.105.3 real: după dezafectare un RPC nou = FARA_SESIUNE, fără rețea; revocarea eșuată / agățată nu împiedică blocarea). Fără constatări noi. Doar o inexactitate de text: copia din realtime se golește după microtask-uri, nu sincron — corectată în comentarii și aici (commit după GO, DOAR comentarii / documentație). DECIZIE: `accessToken` fără refresh acceptat; JWT < 15 min poate scurta accesul = abatere de produs declarată |

Brief-urile și răspunsurile: `paw-data/brief/rocky_f1d_jak_r1..r3.md`, `paw-data/out/rocky_f1d_jak_r1..r3.log`.

GO pe head-ul `0b1044a3`; după GO, un singur commit cu DOAR comentarii (portalClient.js, portalClient.test.js) și acest raport — verificat:
`git diff 0b1044a3 -- src scripts` nu are nicio linie schimbată în afara comentariilor; testele atinse (248 / 248) și build-ul rerulate verzi.

## 7. Corecțiile r1 (runda 2)

- P1-1: `inchide()` nu mai are niciun `await`: portalul dispare imediat (sesiunea scoasă din stare și din oglinda sincronă), o singură închidere
  (a doua chemare găsește sesiunea deja nulă); revocarea (`fn_portal_sesiune_inchide` + `signOut` local) rulează în fundal, fiecare pas cu termen
  (5 s). Test: revocarea agățată -> portalul a dispărut imediat după clic, `signOut` pleacă după termen, o singură revocare.
- P1-2: **un client NOU la fiecare intrare** (`creeazaClient`, fabrica din `portalClient.js`): clientul autentificat e abandonat la ieșire / expirare /
  refuz / demontare (nu se mai folosește, nicio referință), deci ștergerea locală nu depinde de răspunsul logout-ului. Clientul intrării în curs
  e ținut separat (`incercareRef`) și abandonat la demontare; generația se verifică după FIECARE `await` (inclusiv înaintea reconcilierii cu
  `_stare`). Teste: logout 503 -> intrarea următoare pe alt client, cel vechi nu mai primește nicio cerere; demontare în timpul pornirii -> signOut
  pe clientul intrării, rezultatul sosit după nu mai cheamă nimic.
- P2-3: două ceasuri: al telefonului și cel monoton (`performance.now`); expirat când ORICARE trece de termen; timerul de expirare e pe ceasul
  monoton și închide necondiționat; la revenirea în pagină se întreabă și serverul (refuz cert -> PIN, rețea -> nimic). Teste: ceasul dat înapoi
  cu o oră + 15 min monotone -> PIN; revenire cu refuz de server -> PIN, cu rețea căzută -> rămâne.
- P2-4: `problemaCod` acceptă orice formă validă ÎNAINTEA diagnosticelor; paritatea PGlite compară și validatorul efectiv al ecranului (35.018
  coduri, inclusiv 5.000 numai din cifre 2-9) + mutantul „fără forma validă întâi” prins.
- P2-5: identitatea locală = `dispozitiv_id` (omonimii rămân două intrări, cu „activat pe ZZ.LL.AAAA” în listă); nimic nu se elimină implicit;
  plafonul de 10 nume se verifică ÎNAINTEA trimiterii (nu se consumă codul), mesaj clar.
- P2-6: cheia e legată de intenție (amprenta nume + cod + telefon, normalizate): aceeași activare reîncercată = aceeași cheie (L05); cod nou / alt
  nume = cheie nouă. Test: necunoscut -> același cod (aceeași cheie) -> cod nou (cheie nouă) -> alt nume (cheie nouă).

## 8. Corecțiile r2 (runda 3)

- P1-1 (sesiunea rămasă în SDK): **clientul portalului nu mai folosește modulul Auth al SDK-ului**. `creeazaSesiunePortal()` creează clientul cu
  opțiunea `accessToken` a supabase-js (fără GoTrueClient: fără sesiune internă, ascultători, reîmprospătare sau stocare); tokenul de acces stă
  într-o variabilă citită la fiecare cerere REST. `dezafecteaza()` o golește SINCRON și întoarce tokenul doar pentru revocare; după asta,
  cererile REST ale clientului pleacă fără token de utilizator, iar garda comună le oprește pe loc (401 FARA_SESIUNE, nimic trimis). Precizare
  (Jakarinos r3): componenta realtime a SDK-ului ține o copie (`accessTokenValue`) golită abia după câteva microtask-uri (nu sincron); portalul
  nu deschide canale realtime, deci copia nu pleacă nicăieri. Revocarea
  (`revocaAccesPortal`): `fn_portal_sesiune_inchide` printr-o instanță temporară dezafectată imediat + logout GoTrue `scope=local`, fiecare cu termen.
  `refresh_token` nu se mai păstrează nicăieri (nu e nevoie: sesiunea de date are 15 minute, tokenul de acces GoTrue trăiește mai mult).
  Teste cu **SDK-ul real** (`src/portal/portalClient.test.js`, transport fals): cerere cu token -> dezafectare -> nimic nu mai pleacă,
  `supabase.auth` nu există, realtime fără token, o sesiune nu vede tokenul alteia, revocarea se termină la 503 și la cereri agățate. Teste
  de ecran: tokenul golit înaintea revocării, revocare 503 / agățată, demontare în timpul pornirii (golire sincronă, răspunsul întârziat nu
  reinstalează nimic).
- P2-1 (pornirea agățată): fiecare RPC al sesiunii (`_porneste`, `_stare` la reconciliere și în monitor) are termen (15 s): depășirea = necunoscut
  -> reconcilierea, apoi „încearcă din nou”, ecranul reactivat, sesiunea abandonată; tichetul nu se retrimite. Test cu promisiuni care nu se
  termină + răspunsul întârziat ignorat.
- Deviație nouă (de confirmat): brief-ul cerea `supabase.auth.setSession` în memorie; din motivul P1-1, sesiunea folosește opțiunea `accessToken`
  (același efect: doar în memorie, dar ștergerea e sincronă și sigură). Dacă expirarea JWT GoTrue din proiect e sub 15 minute, sesiunea se termină
  mai devreme (serverul refuză, ecranul cere PIN-ul).
