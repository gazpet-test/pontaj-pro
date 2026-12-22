# Concedii: cereri automate pe luni + refacere la corectura de pontaj + sold zile CO (20270310b, NEAPLICATA)

Cererea owner-ului (22.12.2026) + intrebarile HR: cererile generate din pontaj impartite pe luni calendaristice, generate la inchiderea
perioadei de CO, fara dubluri cu cererile scanate, refacute cand se scot zile CO din pontaj, si soldul de zile pe fiecare angajat.

## Ce se schimba

| Situatie | Azi | Dupa 20270310b |
|---|---|---|
| Perioada CO 28.11-05.12 (inchisa) | o singura cerere 28.11-05.12 | doua cereri: 28.11-30.11 si 01.12-05.12 |
| Perioada inca deschisa (azi in CO, maine nepontat) | cate o cerere pe zi | la fel (cererile zilnice se consolideaza la inchidere) |
| Momentul generarii | la inchiderea perioadei (ziua de dupa e trecuta / weekend / sarbatoare / pontata altfel) | la fel |
| CO scos din pontaj (UPDATE sau DELETE) | cererea automata ramane gresita | cererea automata NESEMNATA se anuleaza si se reface din pontaj (motivul in observatii + jurnal) |
| Cerere semnata (MP / HR), scanata sau depusa de angajat | - | NU se atinge niciodata automat; daca pontajul nu mai are CO in zilele ei, HR primeste O notificare (o data pe acelasi set de zile) |
| Doua cereri protejate suprapuse (ex. depusa de angajat + automata semnata de MP) | raman | raman (nu se anuleaza automat); HR primeste O notificare pe pereche |
| Zile acoperite de o cerere scanata / semnata | nu se mai genereaza | la fel (fara dubluri) |
| Cereri automate vechi nesemnate peste doua luni | raman | la prima consolidare se anuleaza si se refac pe luni (re-taiere sigura, cu jurnal) |
| Managerul fara drept HR salveaza pontajul | cererea se genereaza doar daca nu trebuie anulat nimic (altfel tot pasul se anuleaza) | creeaza doar bucatile libere; consolidarea / refacerea o face HR sau consolidarea zilnica |
| Sold zile | v_hr_sold_co: drept - zile CO din pontaj | NOU in HR -> Concedii -> "Sold zile": drept, aprobate, in curs, ramase, CO in pontaj, pe an |

## Obiecte

- `fn_concediu_consolidare(integer, date)`: corp nou, aceeasi semnatura / OID / proprietar / DEFINER / ACL. INSERT-ul cererii ramane scris
  direct in functie si corpul nu are ghilimele duble (lantul verificat de `fn_hr_cereri_stare` din 20270309c).
- `fn_concediu_plan_auto(p_employee_id, p_de_la)`: planul dorit (o singura definitie; intern, executabil doar de postgres). Previzualizare pe
  clona: `SELECT * FROM public.fn_concediu_plan_auto(NULL, NULL);`
- `fn_concediu_auto_modificabila(...)`: predicatul "cerere automata nesemnata" (sursa reconciliere, depusa, fara semnaturi, fara scan).
- `fn_concediu_motiv_anulare(...)` (runda 4): motivul anularii, fiecare cu verificarea lui explicita, in ordine: `dublura`, `pontaj_alt_cod`
  (o zi lucratoare din cerere e pontata acum cu alt cod), `co_scos` (o zi lucratoare nu mai are niciun rand de pontaj), `retaiere_luna`,
  `consolidare`, `acoperita` (o cerere semnata / scanata / depusa de om peste ea), `perioada_deschisa` (cerere de mai multe zile peste o
  perioada CO inca deschisa), altfel `nepotrivire_plan` (numarat separat in previzualizare). Vechiul `corectura_pontaj` (ramura implicita)
  nu mai exista.
- Concurenta (runda 4): consolidarea blocheaza TOATE cererile active ale angajatului (FOR NO KEY UPDATE, ORDER BY id) imediat dupa lock-ul
  consultativ si INAINTEA planului. O semnare / scanare in curs e asteptata, iar planul o vede (nu se mai creeaza o inlocuitoare peste o
  cerere tocmai semnata); o semnare care incepe dupa asteapta COMMIT-ul si isi reverifica starea. Proba cu doua sesiuni si bariera:
  `supabase/tests/20270310b_concedii_concurenta.sh` (S1 semnare, S2 scanare, S3 ordinea inversa, S4 mutantul fara blocare = prins).
  Rest declarat (runda 5, corectat dupa review jak r2): o cerere NOUA depusa de om in aceeasi secunda cu consolidarea nu e blocata de
  lock-urile de rand (nu exista inca), iar depunerea nu vede cererile automate (`fn_concediu_suprapunere` le exclude). Repararea automata
  NU e garantata: cererea automata se anuleaza ca `acoperita` la urmatoarea consolidare DOAR cat ramane nesemnata. Daca MP o semneaza
  intre timp, ambele cereri raman protejate si suprapuse: consolidarea nu anuleaza nimic, dar le SEMNALEAZA la HR (jurnal `semnalata` /
  `suprapunere`, cu ambele cereri si zilele comune; o singura notificare "Concediu: cereri suprapuse" pe pereche si pe acelasi set de
  zile, index unic). Decizia (care cerere se anuleaza) ramane la HR. Proba: A10 in proba SQL (scenariul exact din review).
- Ordinea intre angajati (runda 5, L06): toate caile care iau lock-ul angajatului ii parcurg CRESCATOR dupa id, intr-o singura instructiune:
  consolidarea zilnica, trigger-ul de stergere si (schimbarea din runda 5) trigger-ul de salvare `trg_pontaj_co_autogen` - bucla lui pe
  angajatii instructiunii nu avea ORDER BY (o salvare pe angajatii A < B luati in ordinea B, A + consolidarea zilnica = deadlock 40P01, care
  putea pica salvarea pontajului). Migrarea insereaza `ORDER BY employee_id /* 20270310b L06 ... */` in corpul invelit de 20270309b (o
  singura schimbare, verificata in preflight pe corpul de azi; revenirea o scoate octet cu octet).
- Lock-ul GLOBAL al consolidarii (runda 6, review jak r3 P1): ordinea crescatoare NU ajunge pentru o singura instructiune UPSERT (importul
  pontajului din `src/App.jsx` face `upsert` pe `employee_id,date`): PostgreSQL ruleaza trigger-ul AFTER UPDATE (randurile actualizate)
  INAINTEA celui AFTER INSERT (randurile inserate), deci "B actualizat + A inserat" ia B apoi A, iar consolidarea zilnica A apoi B -> ciclu.
  Solutia aleasa (cea mai simpla corecta): `fn_concediu_consolidare` - singurul loc care ia lock-uri de angajat - ia INTAI lock-ul consultativ
  GLOBAL `concediu.consolidare` (inaintea primului lock de angajat, tinut pana la COMMIT). Invariant: cine tine lock-ul unui angajat il tine
  si pe cel global, deci doua tranzactii nu pot tine deodata lock-uri de angajat -> niciun ciclu intre ele, oricare ar fi ordinea din
  instructiune (UPSERT mixt, DESC, mai multe instructiuni). Lock-ul global se ia DUPA ce instructiunea de pontaj si-a scris randurile
  (trigger-e AFTER pe instructiune); cine il tine asteapta doar lock-uri de angajat (tinute doar de el), randuri de cereri (semnarea /
  scanarea nu cer lock-ul global) si lock-ul persoanei din portal (idem). Variantele respinse: lock-urile tuturor angajatilor luate din
  trigger-ul UPDATE (nu vede randurile inserate de aceeasi instructiune; ar cere un trigger nou pe rand + stare pe tranzactie) si amanarea
  consolidarii la COMMIT (trigger-e de constrangere amanate pe rand, alta structura decat invelisul 20270309b). Pretul: consolidarile se
  executa una dupa alta (o salvare de pontaj tine lock-ul global milisecunde, pana la COMMIT-ul cererii ei; consolidarea zilnica cat
  dureaza ea). Ordinea crescatoare din runda 5 ramane ca parcurgere stabila. Limita declarata (mai ingusta decat in runda 5): o tranzactie
  cu MAI MULTE instructiuni care, dupa o consolidare, scrie din nou pontaj / cereri pe randuri tinute de o salvare concurenta poate da 40P01
  (rand contra lock-ului global); ecranul si PostgREST trimit o instructiune pe cerere.
  Probe (doua sesiuni, poarta pe lock-uri): S5 / S5b (salvare / stergere pe doi angajati contra consolidarii zilnice), S6 (trigger-ul cu
  bucla DESC + lock-ul global = fara deadlock), S7 (UPSERT mixt ca importul: MARE actualizat + MIC inserat intr-o instructiune, ordinea
  dovedita din jurnal; fara deadlock), S7m (mutantul fara lock-ul global = 40P01).
- `hr_concediu_auto_jurnal`: jurnal append-only (creata / anulata / semnalata), citire doar HR. Semnalarea `suprapunere` are si
  `cerere_pereche` (cealalta cerere); indexul unic al semnalarilor = (cerere, motiv, zile, pereche), NULLS NOT DISTINCT.
- `trg_pontaj_co_corectura()` + trigger-ul `trg_pontaj_co_corectura_del` (stergerea zilelor CO din pontaj; AFTER DELETE pe instructiune,
  tgtype 8). Langa trigger-ele de azi de pe `pontaj_records` (lista EXACTA ceruta de preflight, nume : functie : tgtype):
  `tg_pontaj_warn_diurna_retroactiv` -> `fn_pontaj_warn_diurna_retroactiv()` 29 (AFTER ROW la INSERT / UPDATE / DELETE - 29 nu are bitul
  BEFORE), `trg_pontaj_co_autogen_ins` 4 si `_upd` 16 (AFTER pe instructiune). La un DELETE, diurna ruleaza intai pe fiecare rand, apoi
  refacerea o data, cu toate randurile sterse; un trigger AFTER nu poate suprima randuri, iar RETURN OLD / NULL e ignorat. Diurna ramane
  neatinsa (amprenta completa comparata in postconditii si in revenire).
- `fn_hr_concediu_sold(p_an)`: soldul, doar HR / owner (42501 altfel).

## Soldul: ce exista si ce lipseste in schema

- Exista: `employees.co_maxim_zile` (drept anual, implicit 21, editabil in fisa angajatului) - folosit ca drept.
- Calculul: zile lucratoare DISTINCTE (fara weekend / sarbatori din `calendar_days`) din cererile aprobate si din cele in curs, intersectate
  cu anul; ramase = drept - aprobate - in curs. Se afiseaza separat zilele CO din pontaj si "fara cerere" = zilele CO din pontaj care nu
  sunt acoperite de nicio cerere activa (runda 4: calculat in BD pe ZILE, `zile_co_fara_cerere`; diferenta totalurilor dadea 0 pentru
  5 zile CO in iulie fara cerere + 5 zile cerute in august).
- LIPSESTE: reportul din anii trecuti (nicio coloana / tabel). Propunere (pas separat, dupa lista de la HR): tabel
  `hr_concediu_report (employee_id, an, zile, sursa, confirmat_de, confirmat_la)` cu UNIQUE (employee_id, an), scris doar printr-un RPC HR,
  iar `fn_hr_concediu_sold` aduna reportul la drept. Nu e in aceasta migrare.

## Proba si revenirea

- Proba locala (PGlite): `node scripts/pglite/test_concedii_pe_luni_local.mjs` (t0 validator + preflight, t1 comportament prin JWT si proba
  SQL `supabase/tests/20270310b_concedii_pe_luni.test.sql`, t2 porti / drepturi, t3 revenire, t4 mutanti). Runda 2 (22.12.2026): verde
  52/52 pe PGlite 0.4.6, inclusiv refuzurile preflight pe alta lista de trigger-e si ordinea diurna -> refacere (A3, A8).
- Clona: apply -> `supabase/tests/20270310b_concedii_pe_luni.test.sql` (se anuleaza singura) -> rollback -> re-apply. Preflight-ul cere corpul
  de azi al consolidarii EXACT (textul din dump-ul 10.11 / 13.11); daca difera, refuza si afiseaza md5-ul corpului gasit. La fel, daca lista
  trigger-elor de pe `pontaj_records` difera, refuza si afiseaza lista gasita.
- Revenire: `supabase/revenire/20270310b_concedii_pe_luni_sold_ROLLBACK.sql` - corpul vechi VERBATIM, obiectele noi sterse, jurnalul pastrat
  ca `hr_concediu_auto_jurnal_arh_20270310b` daca are randuri. Cererile create / anulate intre timp raman (jurnalul le arata). Ordinea:
  intai ecranul vechi, apoi revenirea BD.
- Consecinta la prima rulare dupa aplicare: cererile automate nesemnate din an care trec peste luna sau nu mai corespund pontajului se
  anuleaza si se refac (HR primeste o notificare cumulata). De previzualizat pe clona cu planul de mai sus.
- Runda 3 (22.12.2026, dupa proba clonei): proba SQL scrie `employees.department` (NOT NULL fara implicit pe productie) si refuza din prima,
  cu lista completa, orice alta coloana NOT NULL fara implicit nescrisa de fixture-uri; pe clona (diurna reala) ordinea la DELETE se masoara
  cu un trigger-sonda AFTER ROW pus doar in tranzactia probei. Baza PGlite are acum constrangerea productiei (testul de dinainte pica pe ea
  exact ca pe clona). Verde 68/68 (t5 forma clonei, t6 previzualizarea).
- Runda 4 (22.12.2026, review jak r1): blocarea cererilor inaintea planului (cursa cu semnarea), motivele explicite, soldul "fara cerere"
  pe zile. PGlite verde: t0-t3 + t5 + t6 62/62, t2 + t4 23/23 (mutanti noi: fiecare motiv explicit devenit implicit, soldul pe totaluri).
  Pe clona (coordonatoarea): apply -> proba SQL -> `bash supabase/tests/20270310b_concedii_concurenta.sh` (PSQL in mediu) -> rollback ->
  re-apply; previzualizarea pe productie se reface (motivele noi).
- Runda 5 (22.12.2026, review jak r2): ordinea comuna a angajatilor in trigger-ul de salvare (L06), semnalarea suprapunerilor intre cereri
  protejate (repararea automata nu mai e declarata garantata), soldul pe pagini keyset pe `angajat_id` pana la pagina goala (L23) si
  reincarcat dupa fiecare reincarcare a cererilor (`reloadKey`, L24). PGlite: t0 28/28, t1+t2+t3+t5+t6 si t3+t4 verzi (mutanti noi:
  fara semnalarea suprapunerilor, suprapunerea anuleaza cererea protejata, trigger-ul in ordine descrescatoare, previzualizarea fara
  suprapuneri); revenirea refuza un trigger schimbat dupa aplicare, iar lantul de reveniri 20270310b -> 20270309c -> 20270309b trece.
  Pe clona: S5 / S5b / S6 in proba de concurenta (doua sesiuni, doi angajati; S6 = mutantul fara ordine trebuie sa dea 40P01).
- Runda 6 (22.12.2026, review jak r3): (1) lock-ul GLOBAL al consolidarii (mai sus) contra deadlock-ului UPSERT mixt; proba de concurenta
  are S7 / S7m, iar S6 verifica acum ca bucla DESC NU mai da deadlock. (2) L24: bucla de pagini a soldului primeste un AbortSignal si se
  OPRESTE (verificat inaintea fiecarei pagini si dupa fiecare raspuns; semnalul ajunge si la cererea supabase prin `abortSignal`); panoul
  anuleaza incarcarea veche la o incarcare noua (alt an, "Reincarca", `reloadKey`) si la demontare. Teste: `src/hr/concediiSold.test.js`
  (logica) si `src/hr/ConcediiSold.dom.test.jsx` (ecran, jsdom: demontare, alt an, reincarcare in timpul incarcarii), 6 mutanti prinsi.

## Previzualizarea pe productie (doar citire)

`supabase/tests/20270310b_previzualizare_productie.sql`: o singura interogare (CTE-uri) intr-o tranzactie READ ONLY anulata la final, fara
functii / tabele create. Calculeaza pe datele de azi ce face PRIMA consolidare dupa aplicare (`fn_concediu_consolidare(NULL, NULL)` fara JWT):
cererile create (pe angajat si pe luni), cererile anulate cu motivul, semnalarile catre HR, numarul de notificari si valoarea intoarsa.
Planul e corpul `fn_concediu_plan_auto` din migrare, copiat VERBATIM cu trei inlocuiri mecanice (parametrii -> fereastra angajatului,
predicatul `fn_concediu_auto_modificabila` -> corpul lui); la fel motivul (corpul `fn_concediu_motiv_anulare`, marcajele MOTIV, runda 4).
Paritatea textuala si paritatea cu jurnalul primei consolidari pe date sintetice (toate cele 8 motive, fereastra extinsa, perioada deschisa,
cereri semnate / scanate, iar din runda 5 si o pereche de cereri protejate suprapuse = pasul 4) sunt verificate in t6, cu 6 mutanti prinsi. Pe clona:
previzualizarea inainte de consolidare = cea de pe productie; dupa consolidare, jurnalul = sectiunea "1 detaliu" (comanda in antetul fisierului).
