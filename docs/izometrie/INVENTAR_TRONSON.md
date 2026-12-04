Implementat exportul cumulativ INVENTAR pentru tronson, exclusiv în acest worktree. Fără comenzi Git, commit, push, secrete, conexiuni la baze externe sau deploy. PGlite a rulat numai PostgreSQL WASM în memorie, cu date sintetice.

Migrarea este `supabase/migrations/20270204a_izometrie_inventar_tronson.sql`, cu perechea `supabase/revenire/20270204a_izometrie_inventar_tronson_ROLLBACK.sql`. `20270203a_izometrie_clase_drept_ctc.sql` există în worktree-ul taskului CTC-clase; `20270204a` nu există în migrațiile worktree-urilor principale și paralele inspectate. Unicitatea pe TOATE branch-urile origin nu este certificată: nu am rulat Git și nu am actualizat referințe remote. Numărul trebuie reverificat la integrare.

Tabelele existente primesc `tronson_id` cu FK și index; CHECK-urile permit `inventar_tronson` numai cu tronson nenul și pachet nul. Tipurile vechi cer în continuare pachet nenul și tronson nul. Nu există backfill sau modificări ale datelor la aplicare. RPC-urile vechi sunt păstrate; două RPC-uri noi folosesc drepturile existente `fn_sud_drept`, identitatea `auth.uid()` și ordinea tronson FOR UPDATE → deblocare FOR UPDATE. Fotografia compară integral buletinele, eliminările, metodele, coordonatele, clasele și amprentele tuturor pachetelor, inclusiv multiplicitatea. Consumul deblocării și înregistrarea sunt atomice.

Ecranul `src/IzoExportInventarModal.jsx` oferă „Pachet” / „Tot tronsonul”, listează reviziile active incluse și afișează istoricul ambelor tipuri. Logica din `src/lib/izoExportInventar.js` reutilizează lanțul existent, fără filtrul de pachet în modul cumulativ. Dublurile și reviziile inactive sunt tratate de `lantSuduri`, ca înainte. Lipsurile din orice pachet participant cer aceeași deblocare; un pachet activ cu stare nepermisă blochează cumulativul. Fereastra resetează acordul și alegerile la schimbarea modului și ignoră citirile întârziate. Garda comună din `src/lib/izoExportIzo.js` verifică toate amprentele pentru cumulativ; comparația cumulativă nu cere o amprentă fictivă a unui singur pachet.

Fișierul folosește bucket-ul existent `executie-pachete-pdf`, sub dosarul unui pachet verificat ca aparținând tronsonului și proiectului. Acesta este doar un dosar de Storage: exportul rămâne înregistrat pe tronson, fără document duplicat în istoricul unui pachet. Istoricul cumulativ se citește direct din `sud_exporturi`. O înregistrare cu răspuns incert păstrează fișierul și caută exportul după țintă, tip și cale; lipsa ID-ului nu este succes.

Protocolul de livrare: marker de runner legat de tranzacție, READ COMMITTED, plafon EXTINS 15000 și gardă de amprentă globală L15 v2. Intrarea nouă este adăugată atât în lista plafoanelor, cât și în regex-ul de excludere din `src/amprentaGlobalaL15v2.test.js`, păstrând toate intrările anterioare. Cele cinci ștampile Izometrie sunt recalculate după DDL, cu porți verzi PRE și POST. Funcțiile noi sunt verificate prin corp MD5, owner, limbaj, volatilitate, DEFINER, search_path și ACL. Rollback-ul cere 2000 ms, fără amprentă globală, blochează înainte de verificarea datelor și refuză orice export sau deblocare de tronson, inclusiv nefolosită. Refuză și funcții/ACL modificate ulterior.

Validare efectuată:

- `node scripts/pglite/test_izometrie_inventar_tronson_local.mjs`: **40 verificări trecute**. Aplicare → rollback → reaplicare; drepturi ca `authenticated` non-owner; refuz anonim/proiect străin/scriere directă; toate sursele schimbate și mulțimi duplicate; deblocare expirată, nepotrivită, consumată o singură dată; refuz rollback cu export sau deblocare; mutanți care scot comparațiile surselor și lock-ul părinte. Ordinea lock-urilor este verificată pe textul RPC-ului executat, fără simularea unei concurențe reale.
- Aceeași probă execută dryrun-ul de catalog `supabase/tests/20270204a_izometrie_inventar_tronson_dryrun.sql`, compară diferențele cu allow-list-ul `20270204a_izometrie_inventar_tronson.l15.obiecte.tsv` folosind interogarea globală reală L15 v2 și verifică egalitatea catalogului inițial după rollback.
- Vitest: **245 teste trecute, 1 sărit**, în 8 suite: `src/lib/izoExportInventar.test.js`, `src/izoExportInventarBd.test.js`, `src/IzoExportInventarModal.test.jsx`, `src/lib/izoExportIzo.test.js`, `src/izoExportIzoBd.test.js`, `src/exportInventarXlsx.test.js`, `src/lib/izoCoordonate.test.js`, `src/amprentaGlobalaL15v2.test.js`. Cele **11 teste de ecran au rulat cu jsdom**, inclusiv comutare, export cumulativ, istoric mixt și rezultat async vechi. Testul sărit este proba Bash `test_l15_compara_liste.sh`: Bash nu este disponibil în PATH-ul probei.
- `scripts/livrare_validator.py`: **OK**, 10 instrucțiuni migrare / 8 rollback, cu plafoanele și opțiunile cerute.
- `npx --offline vite build`: **trecut**, 11,05 s, cu avertismentul existent pentru chunk-uri mari.

Dependențele au fost copiate în `node_modules` din instalări locale; jsdom a fost extras din cache npm citit fără modificări. Încercarea inițială `npm ci` a fost refuzată de accesul la registry. Cache-ul, fișierele temporare și logurile create sunt în `.tmp/`; manifestele package ale proiectului nu au fost modificate.

Limite: nu am rulat Postgres real cu două sesiuni/barieră, PostgREST, Storage sau runnerul Bash pe clonă. Fixture-ul folosește corpul real `fn_sud_drept`, dar predicatele de acces Executie sunt sintetice; E2 este real, iar E3/E3b/E4 din fixture verifică ștampilele, nu întreaga schemă de producție. Allow-list-ul L15 este verificat pe această schemă PGlite; manifestul global și baseline-ul reale trebuie generate/revizuite pe clonă de coordonator, înaintea livrării. Timpii PGlite nu dovedesc încadrarea pe producție; plafonul 15000 este declarat conform brief-ului. Nu s-a certificat unicitatea numărului pe toate branch-urile origin.

Conformare cu `C:\Users\Public\paw-data\brief\_LECTII_REVIEW.md`, citit înaintea codului. Cererea explicită autorizează scrierea migrării/RPC-urilor ca fișiere, fără aplicare.

| Regulă | Aplicare / dovadă |
| --- | --- |
| L01 | RPC-urile noi iau FOR UPDATE pe tronson înaintea drepturilor/verificărilor; testul de ordine respinge mutantul fără lock. |
| L02 | Consumul deblocării și INSERT export în același RPC; testul 40001 arată că deblocarea rămâne neconsumată. |
| L03 | Fotografia tuturor surselor este reverificată înaintea înregistrării; cazuri 40001 în PGlite și Vitest. |
| L04 | n/a — fără mișcări de cantități, bani, mailuri sau claim nou; reconcilierea exportului folosește calea încărcării. |
| L05 | Timeout/5xx: fișierul rămâne, recitire pe țintă/tip/cale, istoric explicit; teste timeout și răspuns fără ID. |
| L06 | Comentarii în ambele RPC-uri; tronson → deblocare, fără lock pe pachet; verificări de ordine și mutant în PGlite. Concurență reală netestată. |
| L07 | DML direct rămâne interzis, RLS existente păstrate, scope CHECK pentru ambele tipuri; teste non-owner și dryrun de catalog. |
| L08 | auth.uid() obligatoriu, creat_de scris exclusiv pe server, fără p_user/GUC propriu pentru identitate; test NULL și deblocare a autorului. |
| L09 | fn_sud_drept pe proiectul tronsonului; dosarul Storage trebuie să fie al aceluiași tronson/proiect; sursele străine diferă la comparație. Teste non-MP, proiect și cale străină. |
| L10 | n/a |
| L11 | n/a |
| L12 | Nicio filtrare pe pachet în cumulativ; toate lipsurile rămân vizibile, fără amprentă exportul este blocat; teste lipsuri în al doilea pachet și tronson gol. |
| L13 | Cale ancorată și validată inclusiv contra backslash; parserele sudurilor rămân cele existente; teste cale validă/străină și fotografia invalidă. |
| L14 | Tranzacția runnerului + preflight date legacy + postcondiții; lock înainte de refuzul rollback cu date; apply → rollback → re-apply și catalog restaurat în PGlite. |
| L15 | Gardă globală v2; allow-list verificat cu interogarea canonică; 5 ștampile și porți PRE/POST; corp/atribute/ACL pentru RPC noi și mutant ACL. Baseline real pe clonă netestat. |
| L16 | n/a — nu se introduce o cheie de deduplicare nouă; dublurile sudurilor folosesc regula comună R7, testată pe două pachete. |
| L17 | n/a — nu se introduc parsere numerice sau reguli de calendar; expirarea deblocării folosește timestamp exact ca în RPC existent. |
| L18 | Date/amprente necitite blochează; istoric eșuat rămâne eroare; înregistrare fără ID nu e succes. Teste logică, client și ecran. |
| L19 | evalueazaExportInventar / construiesteRanduriInventar / lantSuduri comune pentru ambele moduri; fără motor cumulativ separat. |
| L20 | Calea veche testată în aceleași suite; cumulativ complet și incomplet, revizii/dubluri, refuz și reaplicare în PGlite. |
| L21 | n/a |
| L22 | n/a |
| L23 | Sursele și istoricul nou folosesc paginarea keyset existentă până la pagina goală; test istoric cumulativ cu maxRows=1. |
| L24 | Generații la citire/istoric/acțiuni, reset pe entitate și mod, protecție unmount; test citire întârziată după schimbarea modului. |
| L25 | Așteptări independente pentru rânduri/Excel; SQL real pentru RPC, CHECK-uri de export și rol authenticated; regresii rulate după migrare. Limitele fixture-ului, concurența și API-ul netestate sunt declarate explicit. |
