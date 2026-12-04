# 20270203a — clasele de locație: dreptul responsabilului CTC (04.12.2026)

Decizia owner-ului (28.11.2026): responsabilul CTC (`ctc_responsabili`) introduce clasele de locație și le poate corecta. Până acum doar managerul de proiect / owner-ul (`fn_sud_drept(p, 'scriere')`).

Design: propunerea din `paw-data\out\rocky_pr4.md` („Propunerea de migrare — dreptul responsabililor CTC pe CLASE”), model `20270121a` (`fn_sud_drept_buletine`).

- Funcție nouă `fn_sud_drept_clase(bigint)` = `coalesce(fn_sud_drept_buletine(p), false)` (owner / MP / responsabil CTC activ cu citirea proiectului), nume propriu ca să poată diverge.
- `fn_sud_clase_incarca` / `_confirma` / `_anuleaza`: corpurile 20270116a verbatim, singura schimbare = condiția de drept + mesajul 42501. Coordonatele, subcontractorul și exportul rămân pe `scriere`.
- Storage `izo-sud-doc`: politicile `sud_doc_incarcare` și `sud_doc_r_ins` — CTC urcă DOAR `clase-<uuid>.txt`.
- Plafon EXTINS 15000 + amprenta globală L15 v2; revenirea 2000 fără amprentă globală (regula clasei). Lista L15: 3 funcții schimbate, 1 creată, 2 politici schimbate.

Scris de cdx (Codex, worktree izolat) — rularea a atins limita de 20 de minute înainte de raport; lucrul păstrat a fost preluat de chat-ul 4b, verificat și completat.

## Teste
- PGlite `scripts/pglite/test_izometrie_clase_drept_ctc_local.mjs`: 87 verificări / mutanți OK (CTC activ încarcă / confirmă / anulează; CTC nu încarcă coordonate; retras / viitor / fără citire = refuz; non-CTC = refuz; MP / owner neschimbați; apply → rollback → re-apply; mutanți pe gărzile PRE plafon / global / porți și garda finală; datele CTC confirmate păstrate la revenire).
- vitest `amprentaGlobalaL15v2`, `IzoCoordonateClase`, `izoCoordonateClaseLogica`: 91/91; `vite build` OK.
