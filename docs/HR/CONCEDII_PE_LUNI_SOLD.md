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
- `hr_concediu_auto_jurnal`: jurnal append-only (creata / anulata / semnalata), citire doar HR.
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
  cu anul; ramase = drept - aprobate - in curs. Se afiseaza separat zilele CO din pontaj si "fara cerere" (pontaj > cereri).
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

## Previzualizarea pe productie (doar citire)

`supabase/tests/20270310b_previzualizare_productie.sql`: o singura interogare (CTE-uri) intr-o tranzactie READ ONLY anulata la final, fara
functii / tabele create. Calculeaza pe datele de azi ce face PRIMA consolidare dupa aplicare (`fn_concediu_consolidare(NULL, NULL)` fara JWT):
cererile create (pe angajat si pe luni), cererile anulate cu motivul, semnalarile catre HR, numarul de notificari si valoarea intoarsa.
Planul e corpul `fn_concediu_plan_auto` din migrare, copiat VERBATIM cu trei inlocuiri mecanice (parametrii -> fereastra angajatului,
predicatul `fn_concediu_auto_modificabila` -> corpul lui); paritatea textuala si paritatea cu jurnalul primei consolidari pe date sintetice
(toate motivele, fereastra extinsa, perioada deschisa, cereri semnate / scanate) sunt verificate in t6, cu 4 mutanti prinsi. Pe clona:
previzualizarea inainte de consolidare = cea de pe productie; dupa consolidare, jurnalul = sectiunea "1 detaliu" (comanda in antetul fisierului).
