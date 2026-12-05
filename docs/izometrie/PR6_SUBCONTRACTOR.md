# PR6 — „Pachet de la subcontractor” (D19): funcția atomică + ecranul

Decizia owner-ului (04.12.2026): varianta A — o funcție pe server care creează pachetul într-o singură tranzacție, plus ecranul.
Migrarea **20270207a_izometrie_subcontractor_pachet** (NEAPLICATĂ; 20270205a / 20270206a sunt rezervate pentru CTC).

## Ce face

Pe tronsonul selectat în Izometrie, butonul **📦 Pachet de la subcontractor** deschide o fereastră cu:

- codul real al documentului, revizia, numele subcontractorului;
- PDF-ul aprobat și centralizatorul Excel (ambele obligatorii; rezerva „citire AI din PDF” nu intră în PR6);
- previzualizarea Excel-ului cu **parserul existent** (`parseCentralizator`, mutat fără copie în `src/lib/izoCentralizator.js`; importul obișnuit
  îl folosește din același loc). Separatoarele (golurile) nu se importă, ca la importul obișnuit, și sunt numărate pe ecran.

La „Creează pachetul integral”: cele două fișiere se încarcă în `izo-sud-doc` (fără upsert, căi `<proiect>/<tronson>/<cheie>.pdf|.xlsx`), apoi
**un singur apel** `fn_sud_subcontr_pachet_creeaza`. În lista pachetelor, pachetele de la subcontractor au eticheta
„Subcontractor · PDF aprobat · <firmă>” și butonul „Retrage marcajul” (prin `fn_sud_subcontr_retrage`, cu versiune + motiv).

## Contractul pe server (`fn_sud_subcontr_pachet_creeaza`, SECURITY DEFINER, EXECUTE doar `authenticated`)

Într-o singură tranzacție, totul sau nimic:

1. **Dreptul**: `fn_sud_drept(proiect, 'scriere')` pe proiectul tronsonului, recitit după lock (42501 altfel).
2. **Cheia intenției** (L04): `sud_subcontr_intentii` (cheie UUID + apelant + hash SHA-256 pe TOT payloadul + rezultat). Aceeași cheie + același
   conținut = același rezultat, fără scrieri noi (și dacă între timp fișierele au peste o oră, fluxul s-a pornit sau marcajul a fost retras);
   aceeași cheie + alt conținut sau alt apelant = refuz. De ce tabel separat, nu coloană pe marcaj: marcajul se poate retrage (activ = false), iar
   intenția trebuie să rămână ca dovadă a ce s-a creat; tabelul n-are FK spre `executie_*`, ca tabelele din perimetrul porților să rămână neatinse.
3. **Fluxul montaj**: pe un tronson cu flux activ → 42501. Motivul: pe flux, rândurile pachetului se scriu doar de scriitorii E4 (E4 §7.4);
   triggerul `a0_izo_flux_tevi` le-ar refuza oricum (dovedit cu un mutant fără garda noastră). Crearea antetului singur ar fi permisă, dar un
   pachet fără rânduri nu e ce cere D19.
4. **Identitatea reală** (fără număr inventat): codul trebuie să aibă forma numerotării proiectului, așa cum o produce
   `tg_pachete_lansare_assign_numar`: `prefix_cod_document` + 5 cifre, iar pentru revizia > 0 sufixul `_rev_<revizie>` (acceptat scris sau nu;
   comparația e cea a marcajului: fără spații, majuscule). Numărul = cele 5 cifre. Antetul se inserează cu `numar_document` + `revizie`, triggerul
   scrie codul (și ridică contorul la număr + 1, regula existentă pentru numerele explicite), apoi codul scris e comparat cu cel real.
   Altă formă (prefix străin, 4 / 6 cifre, 00000, alt sufix de revizie, liniuțe) = 22023 explicit. Pachet existent cu același număr și aceeași
   revizie = 23505 „marchează-l pe cel existent” (verificat sub lock-ul proiectului; UNIQUE-ul din BD rămâne plasa).
5. **Marcajul**: `fn_sud_subcontr_marcheaza` existentă, în aceeași tranzacție (o singură definiție a validărilor de fișiere: în arhiva
   tronsonului, încărcate de apelant în ultima oră, SHA-256, PDF ≠ Excel, marcaj activ unic).
6. **Rândurile**: toate, în ordinea Excel (`poz_in_pachet` = 1..n), cu exact cheile scrise de importul existent (16 câmpuri; chei lipsă sau în plus
   = refuz), tipuri verificate, `lungime_m` în (0, 10000] cu cel mult 3 zecimale (coloana e `numeric(8,3)`: altfel s-ar rotunji în tăcere),
   1–5000 rânduri, maximum 8 MB. Triggerele existente ale rândurilor (serie / sudură unică, garda 2c, renumerotarea) rulează neschimbate: orice
   refuz al lor anulează tot.
7. **Postcondiția**: identitatea antetului, marcajul activ și numărul de rânduri recitite după toate triggerele.

Ordinea lock-urilor (L06, ca la crearea unui antet din client, E4 §7.4 / §10.5): proiectul FOR UPDATE → tronsonul FOR SHARE → advisory
partajat (73010, proiect) → fluxul citit după advisory → cheia intenției → antetul → marcajul → rândurile.

**Runda 8 — poarta E2 (închiderea citirilor)**: corpul funcției nu numește nicio funcție `fn_izo_*`, nici în comentarii. Poarta E2 de producție
(corpul din 20261230a) pune TOATE funcțiile `public.fn_izo_*` ca ținte ale închiderii citirilor registrului; o funcție SECURITY DEFINER din afara
`fn_izo_*` al cărei corp numește una e „citire nerevizuită” și înroșește porțile. Varianta r7 chema `fn_izo_lock_partajat` și a picat așa pe
clona 176. Acum advisory-ul partajat se ia direct, cu exact protocolul acelei funcții: READ COMMITTED cerut (altfel 25001), cheia
`(73010, proiect::integer)`, mod partajat. Corpul `fn_izo_lock_partajat` rămâne fixat prin md5 în PRE (o schimbare de protocol oprește aplicarea),
iar proba PGlite compară lock-ul luat de RPC cu cel luat de funcția registrului (`pg_locks`). Poarta nu e modificată, funcția nu intră pe nicio
listă de excepții și nu e redenumită `fn_izo_*`.

Rezultatul: `{pachet_id, marcaj_id, nr_randuri, cod_document, cheie}`. Pachetul rămâne `draft` (starea „aprobat” se citește din marcaj;
tabelul pachetelor e în perimetrul porților).

## Ecranul și rezultatul necunoscut (L05)

- Intenția (cheia + payloadul exact + rândurile din Excel) se salvează local **înaintea** oricărei încărcări, într-o intrare PROPRIE pe cheia UUID
  (`izo-subcontr-v2:<user>:<proiect>:<tronson>:<uuid>`), verificată prin recitire; fără spațiu local nu pornește nimic. Mai multe file nu se
  suprascriu: o filă care vrea un import nou găsește întâi intențiile nereconciliate ale celorlalte (prin prefix) și o reia pe cea mai veche;
  la rezultat cert / renunțare se șterge doar intrarea proprie. O intrare ilizibilă blochează importurile noi până la renunțarea la ea.
- Cantitățile din Excel cu mai mult de 3 zecimale sunt refuzate de parser (modul `strict`) pe valoarea BRUTĂ, înaintea rotunjirii. Tot în `strict`,
  tipul celulei se verifică înaintea valorii: o celulă-eroare Excel (`#DIV/0!`, `#N/A` …, a cărei valoare citită e codul erorii) oriunde în rând
  și o cantitate logică (TRUE / FALSE) = refuz, cu rândul și coloana. Fișierul se citește cu `sheetStubs` + `cellFormula`, ca o formulă fără
  rezultat calculat salvat să nu dispară (cantitatea ar fi devenit „lipsă” în tăcere): o astfel de formulă = refuz („deschide și salvează în Excel”).
  La formulele matriceale se verifică fiecare celulă din interval (celulele secundare fără rezultat pot lipsi complet la citire).
- La o eroare de încărcare, obiectul din arhivă se verifică prin SHA (același conținut = continuă; altul = oprire, nimic șters).
- Rezultatul e „sigur” doar pentru: succes (cheia întoarsă = cheia trimisă) și refuzurile de validare 22xxx / 23xxx cu răspuns 4xx (nimic scris).
  Rețea / 5xx / 40001 / 55P03 / răspuns fără date / **42501** = necunoscut: intenția rămâne și se reia cu aceeași cheie. 42501 nu dovedește nimic,
  pentru că dreptul se verifică înaintea cheii (un succes pierdut + drept retras ar da 42501 cu pachetul deja creat).
- „Renunță la intenția locală” (cu confirmare) șterge doar marcajul local; nu cheamă serverul. Nu poate dubla pachetul: același cod + revizie e
  refuzat de server („există deja”).
- Mesajele serverului „randul N” sunt traduse în rândul din Excel.
- Fișierele încărcate pentru un import refuzat rămân în arhivă ca „neînregistrate” (se pot curăța după 2 ore, regula existentă a bucket-ului).

## Livrare (o face chat-ul, cu „da”-ul owner-ului)

- Runner: `scripts/livrare_migrare.sh --plafon-tranzactie-ms 15000 --plafon-extins --amprenta-globala <md5> --diferente-globale`; lista L15:
  `supabase/tests/20270207a_izometrie_subcontractor_pachet.l15.obiecte.tsv` (PG17; doar obiecte create, nimic pe `executie_*` / storage / `fn_izo_*`).
- PRE: protocolul runnerului, coliziune, amprentele md5 ale callee-urilor (`fn_sud_drept`, `fn_sud_doc_fisier_ok`, `fn_sud_subcontr_marcheaza`,
  `fn_izo_lock_partajat` — protocolul lock-ului reprodus direct, nu chemată) și ale triggerului de numerotare, triggerul exact (BEFORE INSERT pe rând, fără WHEN, activ), unicitatea
  (proiect, număr, revizie) — în producție e INDEXUL unic `uq_pachete_lansare_doc`, nu o constrângere: PRE verifică în `pg_index` forma exactă
  (unic, btree, fără predicat / expresii / INCLUDE, cele 3 coloane în ordine, ASC, valid, imediat; numele nu contează, o constrângere UNIQUE
  echivalentă e acceptată), coloanele folosite, porțile verzi („nu sunt verzi inainte”). POST: corp / owner / DEFINER / search_path / ACL / RLS / politica exacte, cele 5 ștampile recalculate
  (regula porților: funcția DEFINER scrie în tabelele E4 și ia lock-ul partajat al registrului), porțile verzi („nu sunt verzi dupa” — r8: mesajul
  spune momentul, ca o probă pe clonă să arate dacă poarta era deja roșie). Ștampilele nu se schimbă de fapt
  (obiectele noi sunt în afara perimetrului amprentat — verificat cu porțile reale în proba PGlite).
- Revenirea: `supabase/revenire/20270207a_…_ROLLBACK.sql`, plafon 2000, fără amprentă globală; verifică obiectele exacte (corpul, politica, structura
  tabelului — coloane / tipuri / implicite / constrângeri / un singur index / fără triggere, vederi, FK spre el, moșteniri — și ACL-urile complete,
  inclusiv opțiunea de delegare și drepturile proprietarului,
  același bloc ca POST-ul migrării), ia `LOCK … NOWAIT`
  pe tabelul intențiilor și refuză dacă există vreo intenție (adică vreun pachet creat de RPC, chiar retras). Nu șterge date.
- Dry-run pe clonă: `supabase/tests/20270207a_…_dryrun.sql` (după aplicare, ca postgres; fixturi sintetice DRY-PR6-…; refuzuri fără urme,
  creare integrală, reluare idempotentă, ROLLBACK + verificare „fără urme”). Fluxul montaj nu se pornește pe clonă (are garda lui): refuzul pe
  flux e probat în PGlite.

**Atenție la clonă**: corpul triggerului de numerotare nu există în migrările din repo; amprenta lui vine din dumpul schemei clonei
(`scripts/pglite/fixturi/fn_executie_assign_numar_document_clona.sql`). Dacă producția are alt corp, PRE refuză (fail-closed) — se verifică întâi
pe clonă. **Runda 7**: proba pe clona 176 (manifest cu ROLLBACK) a picat pe garda veche, care căuta unicitatea în `pg_constraint`; fixtura PGlite
o crease ca CONSTRAINT, de aceea testele treceau. Acum fixtura reproduce indexul real (`pg_get_indexdef` identic cu producția), iar testul
arată că garda veche pică pe el. **Runda 8**: după unicitate, proba a picat pe poarta E2 (vezi mai sus). Fixtura porților reale folosea corpul
porții din 20261109b și n-avea `fn_izo_lock_partajat` în schemă, de aceea nu vedea refuzul; acum folosește corpul de producție (20261230a, md5
`23da4c3c…` verificat) cu `fn_izo_lock_partajat` sub ștampile, iar testul vechi (d38faff3) pică pe ea cu exact mesajul clonei.

## Probe (locale, fără BD reală)

- `node scripts/pglite/test_izometrie_subcontractor_local.mjs` — 94 de verificări (după review r1: + alt apelant CU drept pe aceeași cheie,
  + 11 abateri de structură / drepturi prinse de revenire înaintea DROP-ului, + 2 mutanți POST de structură; r7: fixtura = indexul unic real,
  garda r6 pică pe el, 15 abateri ale indexului refuzate, constrângerea echivalentă acceptată; r8: poarta E2 de producție — forma r7 și un
  nume `fn_izo_*` doar în comentariu o înroșesc, contractul r8 o lasă verde; lock-ul RPC-ului = lock-ul registrului în `pg_locks`;
  REPEATABLE READ refuzat cu 25001): PRE (23 de refuzuri), aplicare / ROLLBACK / manifest L15 exact /
  revenire / re-aplicare / coliziune; drepturi (alt MP, fără drept, auth NULL, viewer, tronson inexistent); forma rândurilor; fișierele;
  identitatea (9 forme greșite + „există deja”); fluxul; mutanți comportamentali (fără garda de flux, fără prefix, fără „există deja”, fără
  zecimale, fără hash, trigger târziu care rescrie codul, numerotare schimbată); anon / service_role; succes + idempotență; RLS pe intenții;
  revenire refuzată cu date; mutanți POST (corp / RLS / FORCE / ACL / politică) și pe revenire; dry-run-ul versionat; porțile reale neschimbate.
- `src/izoSubcontractor.test.js` (logică), `src/IzoSubcontractorModal.test.jsx` (ecranul real cu client fals; cere `REDARI_JSDOM_DIR`),
  `src/amprentaGlobalaL15v2.test.js` (lista plafonului extins), `node scripts/izometrie/porti_regula.mjs` (OK), `npx vite build`.
- Paritatea parserului: corpul mutat e identic cu cel din `ImportExcelIzometrie.jsx` de pe main pe calea obișnuită; modul `strict` (folosit doar
  aici) adaugă refuzuri: > 5000 rânduri, date într-un rând clasat „separator”, cantitate ambiguă (`1,23`), mai multe documente / tronsoane.

Limite declarate: PGlite e o singură sesiune (fără probă de concurență reală / NOWAIT al revenirii); garda 2c și triggerele de serie / sudură unică
ale producției nu sunt în schelet (le exercită dry-run-ul pe clonă); fără PostgREST real.

## Ce rămâne

- `km_start_m` al antetului nu e în semnătura cerută: pachetul se creează fără km de start (importul obișnuit îl pune separat). Se poate
  completa după, din antet, sau printr-un parametru nou (decizie owner).
- Rezerva AI din PDF (fără Excel) — pas următor, cu regula R10 (plafon comun, rezervare atomică).
- Conflictele de serie / sudură nu se previzualizează ca la importul obișnuit: serverul refuză tot, cu mesajul triggerului.

## Conformare L01–L25

| Regulă | Cum |
|---|---|
| L01 | Proiectul FOR UPDATE înaintea oricărei verificări; dreptul și fluxul citite după lock / advisory; claim prin PK (`INSERT … ON CONFLICT DO NOTHING RETURNING`). |
| L02 | Antet + marcaj + rânduri + intenție într-un singur RPC plpgsql; clientul nu înlănțuie scrieri (doar încărcările, înainte, fără ștergeri). |
| L03 | Postcondiția recitește identitatea / marcajul / numărul de rânduri; rezultatul e legat de cheia intenției. |
| L04 | Cheie UUID per intenție, PK, hash pe tot payloadul; aceeași cheie + alt hash / alt apelant = refuz (testat, + mutant fără hash). |
| L05 | Intenția salvată înainte de încărcări, păstrată la necunoscut (inclusiv 42501), reluare cu aceeași cheie; fără ștergeri de fișiere. |
| L06 | Ordinea scrisă în comentariul funcției: proiect → tronson → advisory → cheie → antet → marcaj → rânduri (ca E4 §7.4 / §10.5). |
| L07 | Regula e în BD (RPC DEFINER); tabelul intențiilor fără INSERT / UPDATE / DELETE pentru clienți (testat); garda de flux existentă rămâne. |
| L08 | Apelantul = `auth.uid()`; `creat_de` pus de server. |
| L09 | Dreptul pe proiectul tronsonului (recitit sub lock); fișierele verificate pe proiect / tronson / apelant de marcajul existent; test cu alt MP. |
| L10 | n/a |
| L11 | Codul real acceptat doar exact în forma numerotării (fără subsir / prima apariție); 5 cifre exacte. |
| L12 | Rândurile: toate sau nimic; strict: date într-un „separator”, cantitate ambiguă, documente multiple = refuz; separatoarele goale numărate pe ecran. |
| L13 | Regex ancorat `([0-9]{5})$` + comparație exactă cu forma completă; teste pozitive și negative. |
| L14 | O tranzacție prin runner; PRE / POST; revenirea cu LOCK NOWAIT înaintea verificării „fără date”; apply → revenire → re-apply testat. |
| L15 | Amprente md5 pe callee + trigger, triggerul exact, ACL / RLS / politică exacte în POST, listă L15 exactă, porți PRE / POST (testate cu corpul E2 de producție). Poarta nu e slăbită. |
| L16 | Unicitatea antetului = indexul unic existent `uq_pachete_lansare_doc` (proiect, număr, revizie), verificat exact în PRE; cheia intenției = PK; marcajul = indexul activ existent. |
| L17 | Lungimea: fără rotunjire tăcută (> 3 zecimale = refuz pe server și în ecran, cu rândul din Excel). |
| L18 | Eroare ≠ gol: lista pachetelor / marcajelor arată eroarea, nu „niciun pachet”; statusurile RPC pe listă albă. |
| L19 | Parserul și maparea rândurilor = o singură definiție (`src/lib/izoCentralizator.js`), folosită de ambele importuri; validările fișierelor = RPC-ul existent. r8: lock-ul partajat e reprodus (poarta E2 nu permite apelul); dublarea e acoperită de amprenta md5 a `fn_izo_lock_partajat` în PRE + test de paritate pe `pg_locks`. |
| L20 | Testate căile legitime (cod cu / fără sufix, minuscule / spații, separator trimis) și refuzurile; retragerea marcajului după creare. |
| L21 | n/a (fără AI) |
| L22 | n/a (fără AI) |
| L23 | Pachetele și marcajele citite keyset pe id până la pagina goală. |
| L24 | Token de generație pe încărcarea listei, pe Excel și pe salvare; rezultatul aplicat doar pe ținta curentă; dublu click blocat. |
| L25 | Triggerul de numerotare și garda de flux = corpuri reale; apelurile ca `authenticated` cu ambele surse JWT; mutanți pe fiecare gardă. |
