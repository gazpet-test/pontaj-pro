# Km scris de mână pe un rând (TKT-2026-0407, migrarea 20270219a)

Cererea (Lot 1, 10.12.2026): „vreau să scriu de mână poziția km pe un anumit rând; locurile goale din pachet sunt lăsate intenționat pentru țevi care vin mai târziu”.

## Regula (server: `fn_executie_recalc_poz_km`)
- Coloana `executie_tevi.poz_km_manual_m` (integer, metri, `NULL` = calcul automat, CHECK ≥ 0).
- Pe un rând ne-separator cu km manual: `poz_km_m` = km-ul manual, iar el devine **ancoră**: rândurile următoare continuă de la el cu lungimile lor. Lungimea rândului manual nu se mai adaugă peste ancoră.
- Primul rând cu km manual câștigă și față de km start al pachetului.
- Separator: km-ul manual e ignorat, POZ KM rămâne `NULL`.
- Km start `NULL` pe pachet: toate pozițiile `NULL` (regula de dinainte, neschimbată; și km-ul manual e ignorat).
- Rotunjirea la metru rămâne cea de dinainte (`ROUND(numeric)` pe cumulatul exact).
- Fără niciun km manual, rezultatul e identic cu cel de dinainte (paritate probată pe clonă).
- `fn_executie_tevi_trg_update_recalc` recalculează și când se schimbă `poz_km_manual_m`.

## Garda de flux
`fn_izo_flux_garda` nu se schimbă: pe tronsoanele cu flux de montaj clientul nu poate edita nicio coloană din `executie_tevi` (nici `lungime_m`), iar coloana nouă e protejată la fel. Scrierile interne leagă / dezleagă compară imagini în care coloana nouă nu se schimbă.

## Ecran (`src/Izometrie.jsx`, `src/lib/izoKmManual.js`)
- Celula POZ KM se poate edita pe țeavă / curbă / legare (nu pe separator). Acceptă `52+485`, `52485`, `52 + 485`, zecimale rotunjite la metru; gol = revine la automat. Refuză text, negative, metri după „+” ≥ 1000, valori > 10 000 000.
- Salvarea scrie doar `poz_km_manual_m`, cu verificarea valorii vechi (CAS); rând schimbat între timp / eroare = mesaj și reîncărcare.
- Previzualizarea folosește aceeași regulă ca serverul (inclusiv km start `NULL` = gol și rotunjirea la metru).
- Km-ul manual apare cu ✎ și culoare portocalie.
- Importul Excel în modul „înlocuiește” șterge rândurile vechi, deci și km-urile manuale ale lor (comportament existent al importului).

## Concurență
Recalcularea rulează pe tot pachetul la fiecare instrucțiune (ca la `lungime_m`, comportament existent). Două editări simultane pe rânduri diferite ale aceluiași pachet pot lăsa o valoare calculată dintr-o imagine mai veche până la următoarea editare; e o limită veche a recalculării, nu una introdusă aici.

## Probe
- Clona 176 prin runner (plafon extins + amprenta globală L15 v2): manifest = `supabase/tests/20270219a_izometrie_km_manual.l15.obiecte.tsv` (4 obiecte), porți verzi, proba funcțională `supabase/tests/20270219a_izometrie_km_manual_functional.sql` (automat, ancoră, separator, primul rând, revenire la automat, km start NULL, CHECK negativ), revenire exactă, GLOBAL final = inițial.
- vitest `src/lib/izoKmManual.test.js`.

## Revenire
`supabase/revenire/20270219a_izometrie_km_manual_ROLLBACK.sql` (2000 ms, fără amprenta globală): refuză cât există km manuali (date ale utilizatorilor), repune corpurile vechi exacte (md5 verificate), scoate coloana și CHECK-ul, recalculează ștampilele porților.
