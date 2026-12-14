# Instruiri zilnice — MP-ul alocă / mută singur utilajele proiectului lui

Decizia lui Răzvan (13.12.2026, varianta A). Migrarea `20270227a_instruiri_utilaje_mp` (NEAPLICATĂ) + panoul „🚜 Utilaje pe șantier” din fila „🦺 Instruiri zilnice”.

## Ce face
- MP-ul alege un utilaj **funcțional** (`logistica_active.stare = 'Functional'`, nevândut) și îl alocă pe șantierul proiectului (`executie_proiecte.site_id`) de la ziua selectată până la o dată de sfârșit (implicit +30 de zile). Alocarea intră **imediat aprobată** în `logistica_alocari`.
- Dacă utilajul e pe alt șantier la acea dată, alocarea veche se **închide la data mutării** (`data_finalizare` = amiaza (ora României) zilei mutării — serializată în UTC cade tot în aceeași zi —, `data_end` = ziua dinainte), chiar dacă MP-ul nu are drept pe acel proiect (utilajul e fizic la el). Dreptul se cere DOAR pe proiectul **destinație** (`fn_executie_acces_*`); nu se acordă nimic în `user_module_access`.
- „Scoate” închide alocarea utilajului pe proiectul MP-ului, de la ziua selectată.
- Marcajul „pusă / mutată / eliberată de MP, cine, când”: scris în coloanele de text existente (`observatii_aprobare` / `observatii_finalizare`) ȘI în jurnalul `logistica_alocari_jurnal` (nu s-a modificat structura `logistica_alocari`).

## Garanții (RPC-uri `SECURITY DEFINER`, `search_path` fix, `auth.uid()`)
- Doar `authenticated`; nu `anon` / `PUBLIC` / `service_role` (postcondiție în migrare). Funcțiile interne (`fn_alocari_nume_cont`, `fn_alocari_ziua_ro`) nu sunt chemabile de clienți.
- **Lock pe utilaj** (`FOR UPDATE` pe `logistica_active`) + **„alocarea văzută”**: ecranul trimite id-ul alocării curente pe care a văzut-o (sau NULL); dacă între timp alt cont a alocat / mutat utilajul, refuz „starea utilajului s-a schimbat” (nu suprascrie orbește). Probă cu două sesiuni pe clonă, cu mutant.
- Limite: data de start între azi−7 și azi+30, sfârșit ≥ start, cel mult 366 de zile; refuz dacă utilajul are alocări ulterioare în perioada cerută (se rezolvă din Logistică).
- Jurnalul `logistica_alocari_jurnal`: scriere doar prin RPC-uri, citire pentru orice cont logat.

## Fișa de securitate a–e (RPC-uri, nu automatizări)
(a) nu citesc conținut extern; (b) scriu `logistica_alocari` + jurnal, nu trimit mesaje, nu ating bani / salarii / drepturi; (c) DEFINER cu drept verificat în cod pe proiectul destinație; (d) chemabile doar de conturi logate cu drept pe proiect; (e) fiecare acțiune e un gest explicit al MP-ului, cu confirmare la mutare, și rămâne în jurnal.

## Risc separat pentru Răzvan (NU se schimbă în acest PR)
RLS pe `public.logistica_alocari` are `INSERT / UPDATE / DELETE` deschise oricărui utilizator logat (`auth.uid() IS NOT NULL`), deci orice cont poate modifica alocările direct, ocolind RPC-urile. De restrâns după ce există RPC-urile pentru Logistică (panoul din PR-ul următor) — doar cu „da”-ul lui Răzvan.

## Ordine de livrare
1. `20270227a` (migrare L15, după „da” Răzvan; probă pe clonă făcută: apply → rollback → reapply, manifest, dry-run, concurență cu mutant).
2. Merge PR (clientul cheamă RPC-urile; înainte de migrare panoul arată mesajul „migrarea 20270227a neaplicată”).
3. Panoul din Logistică (Mitrache: listă, prelungește, alocă, închide / anulează) vine în PR separat.
Revenire: `supabase/revenire/20270227a_instruiri_utilaje_mp_ROLLBACK.sql` (refuză dacă jurnalul are rânduri).
