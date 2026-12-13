# Logistică — panoul „🚜 Alocări utilaje” (prelungire în masă, alocare, închidere, anulare)

Cerere Răzvan / coordonatoare 13.12.2026. Migrarea `20270227b_logistica_alocari_rpc` (NEAPLICATĂ; cere `20270227a` aplicată) + tab nou în Logistică (`src/logisticaAlocari/`).

## De ce
Nu exista niciun ecran sau cod care scrie în `logistica_alocari` (112 rânduri importate, toate cu sfârșit; toate au expirat la 27.08.2026 pe Lot 1). Fără panou, nimeni din Logistică nu poate prelungi cele ~84 de alocări expirate.

## Ce face
- Listă a alocărilor pe șantier: **active la data X** / **expirate** (sfârșit înainte de data X) / toate nefinalizate; filtre după șantier și „doar puse de MP” (din jurnal). Maxim 600 de rânduri afișate (mesaj explicit dacă sunt mai multe).
- **Prelungește bifatele** până la o dată (lot de cel mult 200; atomic: dacă una singură încalcă regulile — închisă, fără sfârșit, suprapunere cu altă alocare a aceluiași utilaj — nu se modifică nimic).
- **Alocă / mută** un utilaj (funcțional, nevândut) pe un șantier de la o dată; mutarea închide alocările de pe alte șantiere la data mutării (amiaza zilei, ora României; `data_end` = ziua dinainte), cu „alocarea văzută” (concurență).
- **Închide** de la o dată (nu rescrie trecutul) și **Anulează** (status `respinsa` + motiv obligatoriu; doar pentru alocări care nu au început).
- Fiecare acțiune: marcaj în `observatii_*` + rând în `logistica_alocari_jurnal` (sursa `logistica`).

## Drept
RPC-uri `SECURITY DEFINER` (doar `authenticated`): **owner SAU `user_module_access.module` în (`logistica`, `logistica.active`) cu `access_level` `admin` / `editor`** (decizia 13.12.2026; nu se acordă nimic nou; verificat pe producție: 3 admin — printre care Mitrache Alexandru — și 4 editor). Ecranul arată butoanele doar pentru `accessLevel` admin / editor; dreptul real e în BD.

## Acces la ecran vs. drept în RPC
Pagina Logistică (existentă) se deschide numai cu intrare explicită `logistica` (orice nivel); butoanele de scriere apar pentru `admin` / `editor` pe `logistica` SAU, citit din BD, pentru owner / `logistica.active` admin / editor. RPC-urile acceptă și `logistica.active` (decizia 13.12.2026), dar cine are DOAR `logistica.active` nu poate ajunge la pagină: azi există un singur cont cu `logistica.active` (`viewer`, care are și `logistica`), deci cazul nu apare; nu s-a schimbat regula de acces a paginii Logistică.
Prelungirea în masă: maxim 200 de alocări pe lot atomic (bifarea e plafonată; pentru restul se repetă).

## Fișa de securitate a–e (RPC-uri, nu automatizări)
(a) nu citesc conținut extern; (b) scriu `logistica_alocari` + jurnal, nu trimit mesaje, nu ating bani / salarii / drepturi; (c) DEFINER, `search_path` fix, `auth.uid()`, drept verificat în cod; (d) doar `authenticated` (nu `anon` / `PUBLIC` / `service_role`); (e) fiecare acțiune e un gest explicit al unui om, cu confirmare / motiv și jurnal.

## Risc separat pentru Răzvan (NU se schimbă aici)
RLS pe `public.logistica_alocari` are `INSERT / UPDATE / DELETE` deschise oricărui utilizator logat: orice cont poate modifica alocările direct, ocolind aceste RPC-uri. De restrâns (scriere doar prin RPC-uri) **doar cu „da”-ul lui Răzvan**, după ce panoul e livrat și folosit.

## Ordine de livrare
1. `20270227a` (PR #1405) aplicată; 2. `20270227b` (acest PR; manifest generat pe clona cu 227a aplicată) aplicată; 3. merge; panoul apare în tab-ul „🚜 Alocări utilaje”. Revenire: `supabase/revenire/20270227b_logistica_alocari_rpc_ROLLBACK.sql` (doar DROP FUNCTION).
