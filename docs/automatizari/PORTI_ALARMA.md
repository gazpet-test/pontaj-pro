# Alarma porți module

## Runnerul migrarilor

Runnerul compara portile dupa lock-ul de livrare si dupa migrare, inaintea
garzii finale. Portile deja rosii sunt afisate; portile nou rosii opresc
tranzactia. `--permite-porti-rosii "motiv de cel putin 10 caractere"` permite
exceptia si afiseaza motivul; aprobarea ownerului ramane necesara operational.
Functia absenta este semnalata. Reconcilierea citeste portile in read-only.
Calculele se executa in plafonul tranzactiei si pot provoca timeout. Lock-ul
coordoneaza numai livrarile care folosesc runnerul; DDL extern nu este blocat.
Rezultatul depinde de functiile din registru si de privilegiile apelantului;
nu inlocuieste amprenta globala L15. Nu se considera verificat pe PostgreSQL
pana la rularea testelor de integrare pe clona.

Registrul conține funcțiile monitorizate; starea reține ultima verificare, iar jurnalul doar tranzițiile. Prima stare verde nu produce jurnal; prima stare roșie sau eroare produce semnal. O eroare păstrează momentul roșu anterior până la verde. Alerta este vizibilă ownerului în Administrator. Lipsa unei verificări recente nu este detectată automat.

După aplicarea migrării, cronul se configurează separat ca postgres:

```sql
SELECT cron.schedule('porti_verifica_15min', '*/15 * * * *', $$SELECT public.fn_porti_verifica()$$);
```

Oprire: `SELECT cron.unschedule('porti_verifica_15min');`. Oprirea semnalizării necesită și dezactivarea taskului Windows. Cronul verifică la maximum 15 minute în condiții normale; livrarea depinde și de programarea scriptului, disponibilitatea BD, a serverului și de coordonatoare. Nu există garanție de livrare în 15 minute.

`scripts/server/porti_semnal.py` folosește psql și pgpass, citește cel mult 50 de tranziții, scrie UTF-8 în directorul local de semnale, apoi marchează exact ID-urile scrise. Se configurează ulterior cu `scripts/server/task_nou.sh`. Setările PG de conexiune se furnizează în mediul taskului; parola rămâne în pgpass. Un lock local împiedică suprapunerea; după o oprire brutală se verifică procesul și se șterge manual lockul rămas. Eșecul după scriere poate produce duplicat la reluare: reconciliați fișierul și jurnalul înainte de reluare. Coordonatoarea trimite WhatsApp; scriptul nu trimite mesaje.

Fișa de securitate:

a. Nu citește conținut extern; rezultatele funcțiilor din registru sunt date.
b. Verificarea scrie numai în `porti_stare` și `porti_jurnal`, cu condiția ca funcțiile înregistrate să fie ele însele fără efecte laterale. Scriptul marchează `porti_jurnal`; fișierele sunt locale.
c. Cronul rulează ca postgres, scriptul prin psql cu pgpass pentru conexiune neinteractivă; contul și ACL-urile serverului trebuie limitate și revizuite.
d. Cronul și service_role pot executa verificarea; doar ownerul citește prin UI/RLS. Rolurile privilegiate ale bazei pot accesa direct datele. Scriptul necesită drepturi de citire și actualizare jurnal.
e. Nu se șterg date; WhatsApp se trimite numai prin coordonatoare. Rollbackul refuză dacă există stare, istoric sau modificări în registru.

O funcție nouă se adaugă prin migrare revizuită, de exemplu `INSERT INTO public.porti_registru (functie, modul) VALUES ('fn_exemplu_porti_lipsa', 'exemplu');`. Verificați înainte semnătura fără argumente, rezultatul text[], drepturile și toate efectele laterale. Funcțiile sunt apelate cu privilegiile definitorului; registrul nu trebuie editat din client. Citirea pentru runner propagă erorile și nu scrie direct, dar nu poate garanta că funcțiile apelate sunt fără efecte laterale. `rosu_din` nu reprezintă momentul exact al defectului, ci prima verificare roșie.
