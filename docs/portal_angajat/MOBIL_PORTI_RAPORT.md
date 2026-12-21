# Ecranul de telefon /m: porți de afișare pe fiecare buton (21.12.2026)

Decizia (varianta A, fără migrare): în `/m` (`src/AppMobilManageri.jsx`) FIECARE buton se arată doar dacă utilizatorul are dreptul
pe care îl cer ruta / serverul unde duce butonul. „Fără drept” și „necunoscut / eroare / încă se încarcă” = ascuns (fail-closed, L18).
Rutele, `ProtectedRoute`, RPC-urile și funcțiile edge NU s-au schimbat: ele refuză oricum; aici e doar vizibilitatea.

## Butoane -> condiția nouă

| Buton | Înainte | Acum (sursa regulii) |
|---|---|---|
| Raport lucrare | mereu | owner (cu bypass) SAU cel puțin o lucrare încărcată CU SUCCES (`profile_sites`; owner: lucrările active). Lista care nu s-a putut citi = buton ascuns + mesaj „lista lucrărilor nu s-a putut încărca” (nu „0 lucrări”). Cât se încarcă: ecranul „Se încarcă…”, niciun buton. |
| Pontaj echipă | mereu | `areModul(profil, 'pontajpro')` = regula rutei `/pontaj` (cheia exactă sau sub-modul `pontajpro.*`; owner cu bypass) |
| Raportare problemă | mereu | `esteContIntern(user)` = regula gărzii `DoarIntern` a rutei `/tichete` (e-mail @gazpet.ro, din `getUser`). Fără bypass de owner, ca garda. |
| Cerere transport | mereu | `areModul(profil, 'logistica')` = regula rutei `/logistica` |
| Uscare conductă | owner sau rândul `executie` editor/admin citit separat; citire eșuată = SE ARĂTA | `arataButonUscare(profil)` = owner (cu bypass) SAU `module_access_levels.executie` ∈ {editor, admin}, cheia EXACTĂ; profil necunoscut = ascuns. Fără citire proprie (sursa = profilul AuthContext). |
| Concedii de aprobat | `fn_concediu_mp_este_aprobator` = true | neschimbat |
| Portalul meu | `fn_portal_acces_disponibil` = true (clientul legat de cont) | neschimbat |
| Probe presiune | `probe_teren_acces(true)` = true | neschimbat |

Contul „teren” (rolul din JWT) primește în continuare doar ecranul portalului (`PortalPagina`), fără nicio citire: neschimbat.
Un cont fără niciun buton vede un mesaj („Nu ai încă nicio acțiune disponibilă aici…”), nu un ecran gol.

Condiții comune ale profilului (`profilVerificat`): profilul din AuthContext contează DOAR dacă `profileReady === true`, e al contului
pentru care s-a încărcat ecranul (`authProfile.id` = utilizatorul din `getUser`) și sesiunea nu s-a schimbat între timp (ascultătorul
`onAuthStateChange` existent). Altfel butoanele Pontaj / Transport / Uscare se ascund până e gata (nu „fals” definitiv: revin la
reîncărcarea profilului). La schimbarea contului sesiunii se ascund toate cele 5 butoane (datele încărcate sunt ale contului vechi).

### Uscare: ce verifică serverul (citit din `supabase/migrations`, neschimbat)

Toate RPC-urile uscării (`fn_executie_uscare_salveaza`, `_stare`, `_poza`, `_retrage`), politicile tabelelor și ale Storage-ului
(`fn_executie_uscare_obiect`) cheamă `fn_executie_nod_drept(proiect, scriere)` (ultima definiție: 20261209a): owner SAU
`user_module_access.module = 'executie'` EXACT cu nivel editor / admin (viewer doar la citire), plus `fn_executie_proiect_permis`
pe proiect. **Sub-modulele `executie.*` NU dau acces la uscare** pe server, deci nici butonul (testat: `executie.izometrie` admin =
ascuns). Regula butonului rămâne doar condiția de MODUL; dreptul pe proiect îl verifică ecranul de uscare la apăsare, ca înainte.

## Bypass-ul owner-ului (decizia rămâne la owner)

`OWNER_VEDE_TOT = true` în `src/lib/accesModul.js` (o singură constantă, o linie). Azi owner-ul vede tot în /m, ca înainte.
Cu `false`, owner-ul se comportă în /m ca orice cont (vede doar ce are bifat în `user_module_access`; „Raport lucrare” după lucrări).
Se aplică DOAR ecranului /m: `hasModuleAccess` (rutele) cheamă `areModul(…, true)`, deci rutele păstrează mereu bypass-ul.
Testele pure și cele de ecran rulează în AMBELE valori (pe ecran, constanta e înlocuită prin mock cu un comutator).

## Fișiere

- NOU `src/lib/accesModul.js`: `OWNER_VEDE_TOT`, `areModul` (expresia veche a `hasModuleAccess`, cu parametrul de bypass),
  `areNivelModul` (cheia exactă, nivel din `module_access_levels`, formă greșită = false), `esteContIntern` (regula `DoarIntern`).
- NOU `src/mobilPortiLogica.js`: `profilVerificat`, `vizibilitateButoane` (cele 5 porți, implicit cu `OWNER_VEDE_TOT`).
- `src/App.jsx`: `hasModuleAccess` păstrează numele și cheia ADMIN (`areAccesAdministrator`, neatinsă) și delegă la
  `areModul(profile, moduleName, true)`; `DoarIntern` cheamă `esteContIntern(user)` (aceeași expresie); `RutaMobil` trimite
  `<AppMobilManageri authProfile={profile} authGata={profileReady}/>` (aceeași poartă `ProtectedRoute`).
- `src/AppMobilManageri.jsx`: primește `authProfile` / `authGata`; nu mai citește `user_module_access`; ține starea listei de lucrări
  (`ok` / `eroare`), utilizatorul încărcat și contul sesiunii; lista de butoane are câmpul `vizibil` pe FIECARE element și se filtrează
  pe `vizibil === true`; ecranul de uscare nu se mai închide când profilul AuthContext se reîncarcă (se deschide doar din butonul lui).
- `src/uscareMobilLogica.js`: `arataButonUscare(profil, ownerBypass)` = `areNivelModul(profil, 'executie', ['editor','admin'], …)`.
- Teste: NOU `src/lib/accesModul.test.js`, `src/mobilPortiLogica.test.js`, `src/mobilPorti.dom.test.jsx`; adaptate (vezi mai jos)
  `src/uscareMobilLogica.test.js`, `src/UscareMobil.test.jsx`, `src/appMobilPortalErp.dom.test.jsx`,
  `src/portal/portalIntrare.test.js`, `src/portal/portalCaleaErp.test.js`.

## Teste

- **Paritate rute** (`accesModul.test.js`): copia LITERALĂ a vechiului `hasModuleAccess` (origin/main a6e9a309) vs. `hasModuleAccess`
  extras din App.jsx-ul curent, pe matricea 28 profile x 8 module (owner, `is_owner` 'true' / 1, sub-module, prefix fără punct,
  majuscule, cheie lipsă, profil null / undefined, `module_access` undefined / null / text / cu null, cheia ADMIN cu și fără owner):
  rezultate identice, inclusiv „aruncă” acolo unde vechiul arunca. `areModul` fără bypass = vechiul pe același profil cu
  `is_owner: false`. `esteContIntern` = expresia veche din `DoarIntern` pe 12 adrese.
- **Porți pure** (`mobilPortiLogica.test.js`), în ambele valori ale bypass-ului: owner fără bife / cu bife / fără lucrări; manager doar
  `pontajpro` / doar sub-modulul `pontajpro.pontaj` / doar `logistica`; execuție viewer / editor / admin / doar `executie.izometrie`;
  angajat ERP fără module și fără lucrări; cont extern; profil null / negata / al altui cont / sesiune schimbată; lucrări 0 / eroare /
  încă se încarcă / formă greșită.
- **Static**: lista `butoane` are 7 elemente, fiecare cu `vizibil:` calculat (nu literal `true`), fără spread-uri; filtrul
  `vizibil === true`; lansatorul are doar 3 feluri de `<button` (lista, „Probe presiune” sub `probeWrite`, „Înapoi”); /m nu citește
  `user_module_access` și nu importă din App.jsx; `RutaMobil` trimite profilul.
- **Ecran** (`mobilPorti.dom.test.jsx`, jsdom, ecranul REAL): matricea de randare de mai sus pe lansator; profilul care devine gata
  face butoanele să apară, iar reîncărcarea lui le ascunde fără să închidă ecranul; lista de lucrări în așteptare = niciun buton;
  eroarea listei = mesaj; schimbarea contului sesiunii = butoanele dispar; Concedii / Probe după răspunsul serverului (`true` strict:
  `'true'` / `1` nu deschid); apăsarea „Uscare” deschide ecranul de uscare.
- **Adaptate, cu motiv**:
  - `uscareMobilLogica.test.js`: testele vechi ale `arataButonUscare` primeau rezultatul citirii `{ data, error }` și cereau ca eroarea
    să ARATE butonul. Decizia de azi e fail-closed, iar sursa e profilul AuthContext: testele noi cer ascuns la necunoscut.
  - `UscareMobil.test.jsx`: clientul fals construiește și profilul AuthContext (același „nivel”); contul de test are o lucrare și e-mail
    intern, ca cele 4 butoane să rămână martorii regresiei; testul „doar rândul propriu de modul” cere acum ZERO citiri
    `user_module_access`; testul L18 „citirea eșuată arată butonul” cere acum butonul ascuns la profil necunoscut și vizibil când e gata.
  - `appMobilPortalErp.dom.test.jsx`: contul fals are o lucrare (martorul „Raport” al ecranului de start, care acum cere o lucrare).
  - `portal/portalIntrare.test.js`, `portal/portalCaleaErp.test.js`: regexurile statice pe `RutaMobil` și pe butonul „Portalul meu”
    urmăresc forma nouă (prop-urile; câmpul `vizibil: !!portalErp` în loc de spread-ul condiționat). Poarta și condiția sunt aceleași.

## Reguli L01-L25

- L18: eroare ≠ gol ≠ necunoscut: lista de lucrări eșuată are stare proprie (`eroare`, mesaj, buton ascuns), profilul negata / al altui
  cont = necunoscut (ascuns, nu „fără drept” definitiv), `true` strict la RPC-uri și la `authGata`; testat în `mobilPortiLogica.test.js`
  și `mobilPorti.dom.test.jsx`.
- L19: o singură definiție: rutele și /m folosesc aceleași funcții (`areModul`, `esteContIntern`, `arataButonUscare` -> `areNivelModul`);
  dublura inevitabilă cu serverul (uscare / raport) e descrisă mai sus și testată pe cazurile serverului (cheia exactă, niveluri).
- L20: testate și căile legitime (owner, fiecare modul, sub-module la rute) și excepțiile (sub-modul la uscare, viewer, extern).
- L24: profilul se aplică doar dacă e al contului încărcat și sesiunea e aceeași (`profilVerificat`); schimbarea contului ascunde
  butoanele (testat pe ecran).
- L25: așteptările vin din regulile rutelor / serverului (brief + migrări), paritatea dintr-o copie literală a codului vechi;
  testul de ecran folosește ecranul real și evenimentele reale; mutanți: vezi Rezultate.
- L07 / L09: n/a ca implementare (doar vizibilitate); serverul și rutele rămân poarta reală, neschimbate.
- L01-L06, L08, L10-L17, L21-L23: n/a (fără SQL, RPC noi, scrieri, edge, AI, paginare, numere / timp).

## Abateri și ce rămâne pentru owner

- **Bypass**: `OWNER_VEDE_TOT` rămâne `true` (ca azi). Schimbarea pe `false` = o linie; testele trec în ambele valori.
- **Raport lucrare vs. server**: serverul (`fn_raport_santier_drept`, 20261209a) cere în plus alocarea în termen (`valid_until`) și
  accesul pe proiectul lucrării (`fn_executie_proiect_permis`). Lista din /m (neschimbată) nu filtrează `valid_until`, deci un cont cu
  doar alocări expirate vede butonul și serverul refuză la deschiderea lucrării. Variante: **A** — rămâne așa (serverul refuză);
  **B** — filtrul `valid_until` și în lista din /m (schimbă și lista de lucrări din raport, PR separat). Recomandare: B, separat.
- **Profilul AuthContext transformă o citire eșuată a drepturilor în listă goală** (`(ma || [])` în `fetchProfile`, neatins): pentru
  butoane efectul e fail-closed (ascuns), dar fără mesaj de eroare și fără reîncercare; singura reîncercare existentă e redeschiderea
  paginii. Nu am schimbat `AuthProvider` (în afara brief-ului).
- **Reîncărcarea profilului** (`profileReady` trece scurt pe `false` la fiecare eveniment de sesiune, inclusiv reîmprospătarea
  tokenului): butoanele Pontaj / Transport / Uscare dispar pentru o clipă și revin, cum cere brief-ul (ascunse până e gata).
- **Meniul de sus** din aplicația completă (`Layout`) ascunde Tichete pentru externi după `profile.email` (altă sursă decât garda
  `DoarIntern`, care folosește `getUser`); neatins aici.

## Rezultate

- Suitele atinse (6 fișiere, cu jsdom): 96 / 96 verzi (`accesModul`, `mobilPortiLogica`, `mobilPorti.dom`, `uscareMobilLogica`,
  `UscareMobil`, `appMobilPortalErp.dom`); plus statice `portalIntrare`, `portalCaleaErp`, `concediiF1b`, `devizTinte`,
  `pozeIncarcare`, `tvAcces`: verzi.
- `npx vite build`: verde.
- Suita completă vitest (cu jsdom, Windows): 12.923 teste verzi, 9 sărite; 535 fișiere verzi, 2 sărite, 1 picat:
  `scripts/noduri_cuplare_import_sql.test.js` — „Invalid or unexpected token” (shebang pe checkout CRLF, cunoscut doar pe Windows,
  trece pe CI; fișier neatins).
- Mutanți pe sursă (17, câte o înlocuire, restaurare pe octeți): TOȚI PRINȘI — uscare fail-open, uscare cu viewer, nivel prin prefix
  `executie.*`, `areModul` fără sub-module, bypass ignorat, profil negata acceptat, profilul altui cont acceptat, sesiune schimbată
  ignorată, raport fără lucrări, raport pe eroare, tichet fără e-mail intern, pontaj pe alt modul, transport fără poartă, lista
  nefiltrată, eroarea listei de lucrări tratată ca listă goală, rutele cu bypass-ul din /m, altă regulă în `DoarIntern`.
- Neverificat: telefonul real (ecranul live), din lipsa unui cont de test cu drepturi diferite fără schimbări de acces.
- Fără migrări, fără funcții edge, fără drepturi, fără date reale. Merge: nu l-am făcut.

## Review Jakarinos

- **Runda 1: NO-GO, un P1** — dacă sesiunea trecea pe alt cont ÎN TIMPUL încărcării inițiale (înainte ca ecranul să-și fi memorat
  contul), ascultătorul ignora evenimentul, iar încărcarea scria apoi contul vechi ca „cont al sesiunii”: butonul „Raportare problemă”
  putea apărea după e-mailul contului vechi pentru un cont nou extern. Confirmate: paritatea `hasModuleAccess` / `DoarIntern`, regula
  exactă `executie` editor / admin, ecranele deschise nu depind de `authGata`.
- **Reparația (r2)**: ascultătorul memorează contul sesiunii de la PRIMUL eveniment (și în timpul încărcării, `sesiuneRef`); încărcarea
  nu-l mai suprascrie; un utilizator citit care nu mai e contul sesiunii oprește încărcarea (nimic cerut pentru contul vechi: profil,
  lucrări, RPC-uri); cât timp contul sesiunii diferă de cel încărcat, lansatorul nu arată NICIUN buton (nici Concedii / Portal / Probe
  decise de server pentru contul vechi) și spune „Contul cu care ești conectat s-a schimbat. Redeschide pagina…”.
  Teste noi: schimbare A -> B (extern) cât `getUser` e în zbor (niciun buton, nicio citire / RPC pentru A); schimbare cât se încarcă
  lucrările (niciun buton, nici Concedii / Probe); eveniment pentru ACELAȘI cont în timpul încărcării (nimic ascuns).
  Mutanți pe reparație: 4 / 5 prinși (forma r1 a ascultătorului, fără oprire pe contul vechi, lista negolită, Probe la cont schimbat);
  al 5-lea („încărcarea suprascrie contul sesiunii”) e ECHIVALENT: după oprirea pe contul vechi, contul sesiunii e fie necunoscut, fie
  egal cu cel încărcat, deci suprascrierea nu schimbă nimic observabil.
  Suitele atinse (11 fișiere): 283 / 283 verzi; `npx vite build` verde.
- **Runda 2: NO-GO, un P1** — cursa inițială A -> B e reparată, dar la A -> B -> A în timpul încărcării, încărcarea continua cu sesiunea
  B (ex. întrebarea probelor) și rezultatul rămânea aplicat după revenirea pe A (ex. „Probe presiune” după drepturile lui B).
- **Reparația (r3)**: o „epocă” a identității (`epocaRef`) crește la ORICE schimbare reală a contului sesiunii (nu la primul eveniment,
  nici la un eveniment pentru același cont). Încărcarea inițială își reține epoca la pornire și, după FIECARE așteptare (sesiune,
  utilizator, profil, probe, lucrări) și în răspunsul „aprobator”, se oprește dacă epoca s-a schimbat: nimic din ea nu se mai aplică,
  lansatorul rămâne fără butoane, cu mesajul „Contul … s-a schimbat. Redeschide pagina…” (și după revenirea pe contul inițial).
  Teste noi: A -> B cât se citește profilul, apoi revenire pe A; A -> B -> A înainte de profil (nicio cerere după); schimbare cât e în
  zbor întrebarea probelor (lucrările nu se mai cer); răspunsul „aprobator” sosit după A -> B -> A nu se aplică, iar datele lui A
  încărcate complet înainte rămân valabile.
  Mutanți pe reparațiile r1 + r2: 10 / 10 prinși (forma r1 a ascultătorului, fără oprire pe contul vechi, lista negolită, Probe la cont
  schimbat, epoca blocată, fără verificare după profil / după probe, aprobatorul aplicat după schimbare, încărcarea oprită fără efect,
  epoca crescută și la primul eveniment).
- **Runda 3: NO-GO, două P2** (P1 din r2 confirmat reparat, inclusiv A -> B -> A și A -> deconectare -> A): (1) ramura contului
  „teren” se aplica ÎNAINTEA verificării epocii (o sesiune teren veche sosită după schimbarea contului deschidea portalul teren);
  (2) dacă primul eveniment era deja contul B și `getUser` întorcea A, încărcarea se oprea fără marcajul definitiv, iar revenirea pe A
  reactiva butoane (ex. „Raportare problemă”).
- **Reparația (r4)**: verificarea epocii stă înaintea ramurii „teren”, plus comparația sesiunii citite cu contul știut de ascultător
  (primul eveniment poate fi deja alt cont); oprirea pe utilizator vechi e definitivă (`opreste()`: niciun buton + mesaj, și după
  revenire). Comportamentul conturilor teren e același când contul nu se schimbă în timpul încărcării.
  Teste noi: sesiunea teren veche sosită după schimbare (primul eveniment = contul nou; după un eveniment pentru contul vechi), fără
  nicio citire / RPC; primul eveniment = B, `getUser` = A, apoi revenire pe A = niciun buton.
  Mutanți pe toate reparațiile (r1-r3): 13 / 13 prinși. Suitele atinse (11 fișiere): 290 / 290 verzi; suita completă: 12.933 verzi
  (același unic fișier picat cunoscut pe Windows); `npx vite build` verde.
- **Runda 4: GO** pe head-ul de cod `64e73480`, fără P0 / P1 / P2 / P3: cele două P2 închise (verificarea epocii și a identității
  înaintea ramurii „teren”; oprirea definitivă la nepotrivirea utilizatorului), protecția A -> B -> A și la deconectare păstrată,
  contul teren neschimbat ajunge direct la portal fără citiri; regulile confirmate în r1-r3 rămân. Commit-ul de după GO atinge
  doar acest raport.
