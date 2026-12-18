# Registrul containerelor de șantier (Logistică) — spec scurt

Data: 18.12.2026 · Cerere: grupul de raportare Lot 1 – Lot 4 (12.12.2026): containerele primesc un **număr scurt** (C1, C2 …) vopsit vizibil pe
ele, plus **seria de pe plăcuță**; inventarul lor se face până la **31.12.2026**. Persoanele apar doar prin rol.

## Ce se folosește (fără tabele noi; o singură migrare mică, 20270229e — trigger de normalizare)
Containerele sunt **active în Logistică**, categoria existentă **Container**, cu subcategoriile existente: Birou, Vestiar, WC/Sanitar, Depozit,
Transport, Pază. Câmpurile:

| Ce | Câmpul existent | Regula |
|---|---|---|
| Nr. scurt (vopsit pe container) | `cod_intern` | `C<n>` (C1, C2 …), fără zero în față; **unic** — garantat de indexul unic existent `ux_logistica_active_cod_intern` (pe toate activele; ecranul salvează numărul normalizat, deci o salvare simultană cu același număr e refuzată de bază); forma canonică pe orice cale de scriere: trigger-ul din migrarea `20270229e_logistica_container_nr_canonic` (normalizează și refuză altă formă decât C<n>, doar la containere); numerele nu se refolosesc (următorul = maximul + 1, inclusiv cele vândute) |
| Seria de pe plăcuță | `serie_sasiu` (afișat „Serie plăcuță”) | text liber, ca pe plăcuță |
| Tipul | subcategoria | Birou / Vestiar / WC-Sanitar / Depozit / Transport / Pază |
| Locația | șantierul activului (`site_id`) + observații (punctul) | ca la celelalte active |
| Poza | poza principală a activului | ca la celelalte active |
| Nr. inventar | `nr_inventar` | obligatoriu la proprietate firmă (regula existentă a registrului imobilizărilor); închiriat / comodat fără |

Containerul e marcat automat **fără motor** (nu apare în alimentări / QR alimentare).

## Ce face codul (PR-ul acestui document)
1. **Formularul activului**, la tipul Container: câmpul „Nr. container (scurt, vopsit pe el)” cu următorul număr liber propus; la salvare, refuz
   dacă forma nu e `C<n>` sau numărul e deja al altui container. „Serie plăcuță” în locul „Serie șasiu (VIN)”.
2. **Eticheta QR a containerului** (butonul „🏷️ QR” din fișă): nr. scurt mare, tipul, seria, și un cod QR care deschide **fișa containerului în
   ERP** (cere cont). Codul QR se generează local, fără serviciu extern. Tipărire A6.
3. **Linkul fișei**: `/logistica?tab=lista&activ_id=<id>` deschide fișa activului (și pentru alte active; legătura exista în cod, dar nu era
   tratată de pagină).

## Datele (separat, cu „da”)
Inventarul trimis pe grup (Excel + poze, Lot 1 – Lot 2) se transformă într-o **previzualizare** (rând pe container: nr. propus, tip, serie,
șantier, punct, poză, nr. inventar) și se încarcă doar după „da”-ul owner-ului. Nimic nu se scrie din cod.

## De lămurit cu owner-ul / contabilitatea
- **Nr. inventar**: containerele proprii au număr în registrul imobilizărilor? Dacă nu, încărcarea cere fie numărul, fie marcarea ca închiriat /
  comodat, unde e cazul.
- **Numerotarea**: C1 … unică pe firmă (propunerea de aici) sau pe lot?
