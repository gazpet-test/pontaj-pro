# Arhiva autorizațiilor — angajați plecați, sudori închiriați, lucrători ai subcontractorilor

Cererea owner-ului, 14.12.2026. Document de design (doar text, fără cod). Repo public: fără nume, coduri de poanson sau numere de autorizații reale.

## De ce
La cartea tehnică Lot 1, doi sudori plecați din firmă au sudat pe lucrare, dar în ERP nu aveau nici fișă de angajat, nici poanson, nici autorizație. De aceea tabelul sudorilor generat din ERP (#1410) nu i-a putut include.

Cerințele:
1. La plecarea unui angajat, autorizațiile, certificatele, poansoanele și scanurile NU dispar: rămân pe fișa inactivă, cu perioada reală, iar poansonul se închide la data plecării.
2. O vedere „Arhivă autorizații” în HR: activ / inactiv, tip (sudor, macaragiu etc.), valabilitate, scan, perioada în firmă.
3. Tabelul sudorilor și celelalte documente de calitate îi includ pe cei care au sudat în perioada lucrării, chiar dacă au plecat între timp.
4. Verificarea fluxului de plecare de azi: ce se pierde și unde.
5. (completare 14.12) Aceeași arhivă acoperă și sudorii închiriați și lucrătorii subcontractorilor. Fluxul simplu e firma externă → lucrători → autorizații / certificate / WPQR, legate de firma lor și de perioada în care au lucrat pentru noi, plus poansonul pe proiect și o alertă la expirare.

## Ce există azi (inventar, citit din BD pe 14.12.2026)

| Ce | Unde | Stare |
|---|---|---|
| Fișa de angajat | `employees` (`active`, `hire_date`, `termination_date`) | 126 activi, 49 inactivi cu dată de încetare, 9 inactivi fără dată |
| Plecarea | trigger `fn_employees_termination_notify` | la `termination_date` ≤ azi: `active = false` și notificare „📦 Mută autorizațiile în arhivă” (owner + HR cu date personale); `fn_portal_revoca_la_plecare` revocă contul de teren |
| Autorizațiile | `hr_autorizatii` (angajat SAU extern; ștergere logică `deleted_at`; scan în `fisier_path`; înlocuire `inlocuita_de_id`) | **nu se șterg la plecare**: 103 autorizații vii pe angajați inactivi; 49 pe externi |
| Fila „📦 Arhivă” din HR | `v_hr_autorizatii_arhiva` (security_invoker) | doar autorizațiile angajaților cu contract încheiat; fără externi, fără poansoane, fără data angajării |
| Poansoanele | `ctc_poansoane` (angajat SAU extern, `de_la` / `pana_la`, `activa` / `retrasa`; codul, titularul și începutul sunt înghețate; nu se șterg) | 28 de rânduri (18 active, 10 retrase); **nu se închid la plecare** |
| Sudorii pentru CTC | `fn_ctc_sudori_persoane()` | întoarce TOATE persoanele cu autorizație de sudor sau poanson, inclusiv inactive și externi, cu toate poansoanele lor |
| Tabelul sudorilor (#1410) | `src/ctc/ctcTabelSudori.js` | rândurile = poansoanele cu stare „activa”; autorizațiile alese implicit = valabile **la data de azi** |
| Cine a sudat ce | `izo_suduri.poanson` (text), `ctc_sudura_executii` / `ctc_sudura_sudori` | 178 din 4181 de suduri au poanson (text, nelegat de registru); execuțiile CTC: 0 rânduri |
| Personalul extern | `hr_personal_extern` (`firma` text, `partener_id`, legătura „fost angajat”) | 39 de persoane, 6 firme; fără perioada de lucru pentru noi |
| WPS / WPQR | CTC → „🔥 WPS și sudori” | ale firmei; WPQR-ul unui sudor extern nu are loc separat |
| Alertele de expirare | rutina HR zilnică (`chuck_norris_hr_zilnic_0700`) | de verificat la implementare dacă acoperă și externii |

## Ce se pierde azi (cerința 4)
Datele nu se șterg; se pierde legătura cu lucrarea:
1. **Poansonul rămâne deschis** după plecare (`pana_la` gol). Pe un registru curat el trebuie să se închidă la data plecării. Altfel un poanson redat altui om se lovește de garda „are deja un titular”.
2. **Tabelul sudorilor ia doar poansoanele „activa”** și judecă valabilitatea la data de azi. Un sudor plecat, cu poansonul retras sau autorizația expirată de atunci, dispare din tabel, deși a sudat valabil în perioada lucrării.
3. **Cine a plecat înainte de ERP nu are fișă deloc.** Nu există un flux de „fișă de arhivă” (angajat istoric, cu perioadă, direct inactiv); asistentul de angajare cere o angajare nouă.
4. **Arhiva HR e incompletă**: lipsesc externii, poansoanele și perioada în firmă, iar notificarea „mută în arhivă” e o acțiune manuală fără efect în date.
5. **Externii nu au perioadă de lucru pentru noi** și nici firmă legată de partener (doar text). De aceea nu se poate spune „a lucrat pe lucrarea X între … și …”.
6. **Legătura sudură → sudor** există doar ca text (`izo_suduri.poanson`) pe o mică parte din suduri, deci „cine a sudat în perioada lucrării” se deduce azi doar din perioadele poansoanelor.

## Ce se schimbă

### A. Plecarea închide poansonul (migrare)
- **Trigger nou** `AFTER UPDATE OF termination_date, active ON employees`, care rulează după garda existentă. La o `termination_date` setată, fiecare poanson „activa” al angajatului, cu `pana_la` gol sau după plecare, primește `pana_la = termination_date`.
  - Starea rămâne „activa”: „retrasa” înseamnă greșeală, nu plecare.
  - Scrierea trece prin garda existentă a poansoanelor. Garda cere cont logat; triggerul rulează în tranzacția HR-ului care a încheiat contractul, deci are `auth.uid()`.
- **Reactivarea** (`termination_date` șters) NU redeschide automat poansonul: omul decide, cu un rând nou sau prelungire. Se notează în notificarea existentă.
- **Datele vechi**: pentru inactivii de azi cu poanson deschis se face un preview (COUNT + listă), apoi „da”-ul owner-ului, apoi UPDATE cu RETURNING (pct. 3).

### B. Fișa de arhivă pentru foști angajați fără fișă
- **Ce este**: un flux scurt în HR → „📦 Arhivă” → „+ Fost angajat”: nume, funcție, data angajării, data plecării (ambele obligatorii, în trecut), apoi autorizațiile (scan + câmpuri) și poansonul cu perioada.
- **Ce creează**: un rând `employees` cu `active = false` direct, fără cont de portal și fără notificările de angajare nouă.
- **Unde e partea delicată**: triggerele de pe `employees` (conturi, colaborare externă, date personale) se verifică pe ramura „inserare inactivă”, pe clonă, înainte de implementare.
- **Alternativa respinsă**: fostul angajat trecut ca extern (`hr_personal_extern`). Ar amesteca istoricul propriu cu colaboratorii, iar legătura „fost angajat” există deja pentru cazul invers.

### C. Externii: firmă → lucrători → autorizații, cu perioadă (migrare)
- **Firma** = partenerul din ERP (`partener_id`, deja pe `hr_personal_extern`). Textul `firma` rămâne doar ca afișare, completat din partener.
- **Perioadele de lucru pentru noi**: tabel nou `hr_extern_perioade` (`extern_id`, `partener_id`, `proiect_id` opțional, `de_la`, `pana_la`, `rol`: sudor închiriat / subcontractor / altul).
  - Un lucrător poate avea mai multe perioade.
  - RLS: citire pentru HR și CTC; scriere doar HR (`can_modify_employees`) sau owner.
- **Ecranul**: HR → „Personal extern” primește vederea pe firmă: firma → lucrătorii ei → pentru fiecare, autorizații / certificate / WPQR (scan, număr, emitent, procedeu, valabilitate) și perioadele.
  - Autorizațiile folosesc `hr_autorizatii` cu `extern_id`, ca azi.
  - WPQR-ul unui sudor e un tip de autorizație din categoria „sudura”, nu un tabel nou.
- **Poansonul pe proiect**: registrul `ctc_poansoane` acceptă deja externi, cu perioadă.
- **Importul repetabil, pe firmă**: un folder sau un pachet de scanuri al firmei trece prin citirea AI existentă (`hr_autorizatii_propuneri`, cu „poarta pe cheltuială”) → propuneri → omul confirmă fiecare autorizație.
  - Același flux ca la angajați, extins la `extern_id`.
  - Conținutul scanurilor e date, nu instrucțiuni.
- **Alerta la expirare**: rutina HR zilnică se extinde la autorizațiile externilor din perioadele în curs, cu destinatari HR și responsabilul CTC al proiectului.
  - Fără mailuri către externi.
  - Rândul din `automatizari` și din `registru_automatizari` se actualizează.

### D. Vederea „Arhivă autorizații” (migrare: view nou)
- **View-ul**: `v_hr_arhiva_autorizatii` (security_invoker) înlocuiește conținutul filei „📦 Arhivă”. Un rând = o autorizație, cu:
  - persoana (angajat / extern), firma, activ / inactiv;
  - perioada în firmă: `hire_date`–`termination_date` la angajați, perioadele din `hr_extern_perioade` la externi;
  - tipul și categoria, numărul, emitentul, valabilitatea (de la / până la / fără expirare), înlocuirea, scanul;
  - poansoanele persoanei, cu perioadele lor.
- **Filtrele**: activ / inactiv / toți, categorie, firmă, „valabilă la data …”, „a lucrat în perioada …”.
- **Accesul**: rămâne ca la fila de azi (date personale). Câmpurile profesionale pentru CTC vin în continuare prin `fn_ctc_sudori_persoane`.
- **Vechiul view** (`v_hr_autorizatii_arhiva`) rămâne până se mută fila, apoi se retrage.

### E. Tabelul sudorilor și documentele de calitate pe perioada lucrării (cod, fără migrare)
- **Perioada lucrării** = intervalul cărții sau proiectului (data de început și cea de sfârșit / azi), ales în fereastră, implicit din proiect.
- **Rândurile** = poansoanele, angajați și externi, care nu sunt „retrasa” și a căror perioadă (`de_la`–`pana_la`, gol = deschis) intersectează perioada lucrării. Nu mai contează dacă azi sunt active.
  - Un poanson „retrasa” (greșeală) nu intră.
  - Un om fără poanson în perioadă nu intră, dar apare într-o listă vizibilă „sudori cu autorizație, fără poanson în perioadă”, ca CTC să completeze registrul.
- **Autorizația implicită** = cea valabilă pe perioada în care omul a lucrat pe lucrare: intersecția dintre perioada poansonului și perioada lucrării.
  - Expirarea se judecă la sfârșitul acestei intersecții, nu la data de azi.
  - Una expirată înaintea intersecției nu se alege implicit.
  - Fără dată și fără „fără expirare” rămâne „necunoscută” (L18).
- **Sursa nu se schimbă**: `fn_ctc_sudori_persoane` întoarce deja persoanele inactive și toate poansoanele.
- **Celelalte documente de calitate** cu sudori (PV-uri, inventarul sudurilor) folosesc aceeași regulă, dintr-o singură funcție pură comună (L19).
- **Mai târziu**: când sudurile au poansonul legat de registru, la data sudurii, „cine a sudat” vine din suduri. Până atunci, din perioadele poansoanelor.

### F. Lot 1, acum (date reale, nu cod)
Pentru cei doi sudori plecați:
- fișă de arhivă (B, sau direct prin SQL, până există ecranul);
- autorizațiile de pe scanuri;
- poansoanele cu perioada reală.

Datele vin de la CTC / sesiunea cărții. Se face cu preview → „da”-ul owner-ului → apply, nu prin acest document.

## Faze
| Fază | Ce | Migrare | Ce deblochează |
|---|---|---|---|
| F0 | E: tabelul sudorilor pe perioada lucrării | nu | cartea Lot 1, imediat după F (datele celor doi) |
| F1 | A + D: plecarea închide poansonul; vederea de arhivă | da | cerințele 1, 2 |
| F2 | B: fișa de arhivă pentru foști angajați | poate (doar dacă triggerele cer o ramură nouă) | cerința 1, pentru cazurile vechi |
| F3 | C: firme externe, perioade, import, alertă | da | completarea din 14.12 |

Fiecare migrare urmează același drum: probă pe clonă (apply + rollback + reapply), review Jakarinos, apoi aplicarea de către coordonatoare cu „da”-ul owner-ului. Ce e vizibil în ERP se anunță utilizatorilor HR / CTC (pct. 13).

## Întrebări pentru owner
1. **Poansonul la plecare**: se închide la data plecării (propus), sau se trece și „retras”?
2. **Perioada lucrării** pentru tabelul sudorilor: din proiect (data de început – recepție / azi), sau aleasă de CTC în fereastră? (propus: implicit din proiect, modificabilă)
3. **Alertele pentru externi**: cine le primește? Propus: HR și responsabilul CTC al proiectului, fără mesaje către firmele externe.
4. **WPQR-ul sudorului**: tip de autorizație în HR (propus), sau document separat în CTC?

## Teste (L25)
- Încheierea contractului închide poansoanele deschise la data plecării; un poanson retras nu se atinge; reactivarea nu redeschide.
- Tabelul sudorilor:
  - sudorul plecat, cu poanson închis în perioada lucrării, intră;
  - autorizația valabilă atunci e aleasă, deși azi e expirată;
  - poansonul retras nu intră;
  - omul fără poanson apare în lista de completat.
- Externul cu două perioade (două lucrări) apare doar pe lucrarea a cărei perioadă o intersectează.
- Vederea de arhivă: angajatul inactiv, externul și fostul angajat fără fișă introdus prin fluxul B apar cu perioada și poansoanele lor; fără drept de date personale = refuz, nu listă goală.
- Fișa de arhivă: inserarea inactivă nu creează cont de portal și nu trimite notificările de angajare.
