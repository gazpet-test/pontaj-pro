# Curățare manuală fișiere NDT neînregistrate — 04.12.2026

## Livrare

- `src/IzoBuletineNdt.jsx:82`: panou de preview, confirmare explicită, raport și reîncărcare inclusiv după erori. Butonul este în bara acțiunilor, vizibil tuturor utilizatorilor ecranului (`:275`).
- `src/izoNdtOrfaniLogica.js:21`: orchestration cu client injectat și logică fără React; citire referințe, selecție, sumar, listare și ștergere.
- `src/izoNdtOrfaniLogica.test.js`: 22 teste cu Supabase mock.
- `src/IzoBuletineNdt.test.jsx:141`: cinci teste noi de ecran și extensii ale mock-ului Storage.

Preview-ul listează numai tronsonul selectat, paginat până la pagina goală. Arată număr, dimensiune totală în octeți, cea mai veche dată și nume/data/dimensiune per fișier. Exclude vârsta <= 2 ore, toate referințele din buletine și sursele împărțirilor rezervate sau mai recente de 24 ore. Sursele cu date/stări necunoscute sunt păstrate. Datele se afișează folosind helperul existent cu Europe/Bucharest.

Confirmarea aplică doar setul din preview, în loturi de maximum 100. Înaintea fiecărui lot recitește referințele. Numără numai numele complete returnate efectiv de Storage, deduplicate și comparate cu cererea. Fișierele înregistrate/protejate între timp intră în numărul rămas. Eroarea oprește loturile, afișează mesaj și nu produce raport de succes. Lista se recitește inclusiv după eroarea ștergerii; dacă recitirea eșuează, vechiul preview este invalidat.

## Diferență necesară față de brief / întrebări deschise

**Acces doar de citire:** în repo, `supabase/migrations/20270128a_izometrie_ndt_impartiri.sql:316` permite SELECT pe `sud_impartiri` numai prin `fn_sud_drept_buletine`. Un utilizator fără acest drept primește `[]` prin RLS, chiar dacă există surse protejate. Politica DELETE descrisă în brief nu verifică împărțirile. Prin urmare, buton pentru toți + ștergere sigură pentru toți nu poate fi garantat doar cu selecturile cerute, în această configurație.

Am păstrat butonul pentru toți, dar am adăugat verificarea read-only a dreptului existent, prin `fn_sud_drept_buletine`, înaintea citirilor de referințe (`izoNdtOrfaniLogica.js:21`). Fals/necunoscut/eroare blochează explicit curățarea. MP/CTC/owner pot continua; funcționalitatea nu este owner-only. **Utilizatorii doar cu citire nu pot finaliza curățarea în această implementare.** Întrebare transmisă utilizatorului: politica SELECT din producție este aceeași? Nu am modificat drepturi, politici sau schema. Nu am presupus o politică de producție mai permisivă decât cea din repo.

**Concurență:** verificarea clientului este apropiată de fiecare remove, fără atomicitate între PostgREST și Storage. RLS descris în brief protejează buletinele și uploaderul la DELETE. O nouă rezervare de împărțire făcută exact după recitire rămâne o fereastră neacoperită de politica descrisă. Nu declar garanție server pentru această condiție și nu am schimbat serverul.

**Raport:** calea cerută `C:\Users\Public\paw-data\out\cdx_ndt_orfani.md` este în afara worktree-ului. Raportul este aici pentru a respecta instrucțiunea explicită „Write only inside the worktree”.

## Verificări efectuate

Comandă: `npx --no-install vitest run src/izoNdtOrfaniLogica.test.js src/izoBuletineNdtLogica.test.js src/izoNdtImparteLogica.test.js src/izoNdtImportDosar.test.js src/IzoBuletineNdt.test.jsx`.

- **179 teste trecute**: 22 noi + 157 existente. După ajustarea fixture-urilor surselor la căi UUID valide, cele 22 noi au fost rulate din nou și au trecut.
- **102 teste de ecran sărite vizibil**: 97 existente + 5 noi. `jsdom` nu este instalat. Am încercat instalarea izolată în `.tmp/jsdom` cu scripts dezactivate; registry npm a fost refuzat cu `EACCES`. Rularea cu `REDARI_JSDOM_DIR` spre acest director a confirmat lipsa dependenței. Testele de ecran nu sunt declarate trecute.
- `npx --no-install vite build`: **trecut**, 1400 module, 11,57 secunde la ultima rulare. Avertismente pentru chunk-uri mari și importuri statice/dinamice din proiect.
- Inițial, npm/Vite/Vitest au eșuat cu `uv_os_homedir ENOMEM` în mediul Windows. Rulările de mai sus au folosit preload-ul local `.tmp/os-homedir.cjs`, care face `os.homedir()` să indice directorul curent. PATH conține executabilul Node instalat în `C:\Program Files\nodejs`; cache npm este în `.tmp/npm-cache`. Configurația aplicației nu a fost modificată.
- Dependențele aplicației au fost copiate local din worktree-ul vecin; `package.json` și `package-lock.json` nu au fost modificate. Harness-ul, cache-ul, dependențele și build-ul sunt în directoare ignorate, exclusiv în worktree.

Testele noi verifică >1000 obiecte și referințe, pagini scurte până la gol, praguri exacte de vârstă, sumar, filtre proiect/tronson, surse rezervate/recente, loturi 100/100/51, rezultate parțiale/zero, reverificare între preview și confirmare și între loturi, erori de citire/ștergere, NULL/metadate invalide, răspunsuri neconforme, anulare la schimbarea generației și vizibilitate RLS neconfirmată.

Nu am rulat Git, conexiuni DB, PostgREST/Storage reale, edge functions, deploy sau mail. Nu am citit și nu am cerut secrete. Mock-urile nu demonstrează politicile RLS reale sau integrarea API; verificarea acestora rămâne în afara autorizării acestei sarcini.

## L01–L25

| Regulă | Aplicare / dovadă |
| --- | --- |
| L01 | `izoNdtOrfaniLogica.js:99`, `stergeOrfani`: recitire înaintea fiecărui lot; teste „între preview și confirmare” și „între loturi”. Fără lock client/server nou; limita concurenței este explicată mai sus. |
| L02 | n/a — fără scrieri în tabele sau operație compusă DB; numai remove Storage conform brief-ului. |
| L03 | n/a — fără lease, derivat, cache sau rezultat AI. |
| L04 | n/a — fără bani/cantități/mail/claim nou. |
| L05 | Eroarea remove produce rezultat necunoscut, oprește loturile; ecranul recitește lista fără retry automat sau succes presupus. Test „eroare la al doilea lot”. |
| L06 | n/a — fără lock-uri sau tranzacții SQL. |
| L07 | DELETE rămâne sub RLS existent, fără bypass. Garda de vizibilitate evită tratarea rândurilor ascunse drept absente (`izoNdtOrfaniLogica.js:21`). Limita privind împărțirile concurente este explicită. |
| L08 | Apeluri cu sesiunea clientului existent; niciun user id sau credential privilegiat transmis. Verificarea dreptului folosește RPC-ul existent, cu proiectul țintă. |
| L09 | Prefix validat și verificat la ștergere; toate selecturile filtrate pe proiect și tronson; test „în afara tronsonului”. RLS rămâne autoritatea finală. |
| L10 | Fără secrete sau identificatori sensibili; erorile răspunsurilor Supabase sunt înlocuite în helper cu mesaje explicite pentru operație, fără serializarea răspunsurilor brute. |
| L11 | n/a — fără extragere/AI sau stabilirea unor dovezi. |
| L12 | Paginare până la gol, NULL invalid, metadate invalide și pagini repetate produc eroare; teste de completitudine și de răspuns invalid. |
| L13 | `izoNdtOrfaniLogica.js:6`: nume ancorat, fără separatori sau segmente . / ..; prefix numeric ancorat. Teste pentru cale validă, traversare și alt tronson. |
| L14 | n/a — fără migrare. |
| L15 | n/a — fără obiecte SQL/politici/ACL modificate. |
| L16 | n/a — fără inserări sau identități persistente noi; numele Storage rămâne identitatea folosită de API. |
| L17 | Durate exacte 2h/24h din timestamp; dimensiuni finite, fără reparsare numerică. `fmtMoment` existent afișează Europe/Bucharest. Testul pragurilor include exact 2h și 24h. |
| L18 | `randuri`, garda RPC cu `data === true`, metadate finite; orice eroare invalidează rezultatul. Teste NULL/erori/listă goală/ștergere parțială/drept necunoscut. |
| L19 | `selecteazaOrfani` comun pentru preview și fiecare lot; bucket și formatarea datei reutilizează helperii existenți. |
| L20 | Calea legitimă și excepțiile sunt acoperite în cele 22 teste pure; teste CTC/citire/refuz confirmare adăugate pe ecran, dar sărite pentru lipsă jsdom. |
| L21 | n/a — fără apel sau răspuns AI. |
| L22 | n/a — fără apel plătit sau contabilizare. |
| L23 | Storage limit 1000 + offset avansat cu numărul primit; referințe keyset id până la gol. Teste >1000 pentru ambele și plafon server redus la 2 rânduri. |
| L24 | `IzoBuletineNdt.jsx:82`: token de generație, blocaj reentrant, invalidare la unmount; panou legat prin key de proiect/tronson, reset la schimbare (`:185`). Helperul verifică generația înainte/după await și oprește buclele. Teste pure de anulare și test ecran adăugat pentru schimbarea tronsonului. Reîncărcarea preview-ului este explicită după acțiune. |
| L25 | Expected-uri fixe și client Supabase mock cu filtre/paginare/contract Storage; proiecții split cu căi UUID conforme. Cazurile malformed sunt intenționat negative. 179 teste trecute; 102 UI sărite. Fără pretenție de test RLS/Postgres sau API real. |
