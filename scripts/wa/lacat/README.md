# Lacătul tab-ului WhatsApp pentru uneltele de pe server (r2)

Un singur proces folosește tab-ul WhatsApp al unui cont (owner / asistent) odată. Lacătul e același fișier ca `wa_jurnal.LacatTab`
(colectorul din PR #1295): `<dosar>/wa_tab_<cont>.lock`, deci uneltele și colectorul se exclud reciproc.

| Fișier | Ce face |
|---|---|
| `wa_lacat.py` | modulul folosit de unelte: `ia()`, `pas()`, `final()`, `la_termen()`, `la_termen_jurnal()`; CLI `stare` / `elibereaza-mort` |
| `wa_lacat_bariera.py` | bariera (r4): un no-op confirmat de tab-ul WhatsApp al contului (Playwright / CDP pe loopback); se instalează lângă `wa_lacat.py` |
| `wa_antet.py` | identitatea conversației (r4): titlul, separat de starea volatilă; numărul exact pentru `--phone` (folosit de `wa_send.py`) |
| `wa_mentenanta.py` | instalarea / revenirea uneltelor sub garda de mentenanță (`verifica`, `instaleaza`, `revino`, `recupereaza`) |
| `test_wa_lacat.py` | luare / eliberare, concurență, `.wa_manual`, termenul intern, spargere, compatibilitate cu colectorul |
| `test_wa_mentenanta.py` | enumerarea verificată a proceselor, instalarea, revenirea cu manifest |
| `test_wa_antet.py` | identitatea conversației: titluri care încep cu „Online” / „Typing” / „Scrie”…, identitate goală, numărul exact |
| `test_mutanti.py` | fiecare reparație scoasă pe rând trebuie să fie prinsă de testul ei |
| `test_fals/` | Playwright FALS cu „driver” copil (ca node.exe-ul real); nicio conexiune de rețea |

## Garanții (după review-ul Jakarinos r1)
- **Luare atomică**: conținutul complet se scrie într-un temporar propriu, apoi rename fără suprascriere; curățarea e înregistrată înainte de prima scriere.
- **Eliberare verificată**: întâi se opresc procesele copil (driverul Playwright), apoi fișierul se mută sub un nume unic, se verifică octet cu octet și abia apoi se șterge. Eșecul se raportează (stderr + `wa_lacat_erori.log`), nu se ignoră.
- **Termenul intern** (gardianul): anularea și etapa ireversibilă (`pas("enter")`) se decid în aceeași secțiune critică; firul principal se oprește la următorul `pas()` / `final()` / `print`; driverul e oprit înainte de eliberare; callback-urile nu fac I/O, jurnalul și tipărirea au limită de timp.
- **Lacăt rămas de la un proces mort**: implicit doar omul (`elibereaza-mort --amprenta`, decizia B); `WA_LACAT_SPARGE_MORT=1` îl sparge automat. Ambele: titular dovedit mort (și fără proces copil viu), mutex care nu se fură după vechime, ștergere doar a lacătului cu octeții verificați; stare necunoscută = refuz.
- **Instalare / revenire**: marcaj de mentenanță + ambele lacăte, fișierele vechi mutate întâi (o lansare a versiunii vechi nu mai pornește), apoi enumerarea Windows verificată (canar, JSON UTF-8, interpretoare fără linie de comandă = refuz dacă omul nu le acceptă), apoi copiile noi cu sha256. Eșec = revenire „toate noile scoase, apoi vechile la loc”; dacă și revenirea pică, garda rămâne (nicio unealtă nouă nu pornește). Revenirea cere manifestul complet și sha256 pe backup și pe live.

## Garanții adăugate în r4 (după review-ul Jakarinos r4)
- **Predarea tab-ului = barieră confirmată, nu timp**: la eliberare (dacă unealta a declarat `foloseste()` sau un driver a fost găsit), în procesul ajutător de la termen și la spargerea unui lacăt mort, lacătul se șterge abia după ce tab-ul confirmă un marcaj nou (browserul aplică mesajele unui tab în ordine). Fără confirmare lacătul RĂMÂNE; doar omul: `elibereaza-mort --tab-verificat "<ce a verificat>"`.
- **Identitatea conversației** (`wa_send.py`): titlul, obligatoriu nevid, egal exact înainte de Enter; `--phone`: numărul exact din titlu / Detalii contact, reverificat înainte de Enter.
- **Mentenanța blocată**: `wa_mentenanta.py recupereaza --config … --backup … --da` — garda moartă verificată, manifestul = inventarul aprobat, enumerarea proceselor, reconciliere fără versiuni amestecate, CAS doar pe garda verificată, jurnal `recuperare_*.json`; orice nepotrivire = refuz, nimic schimbat.

## Teste (Windows, fără WhatsApp, fără Edge)
```
python -X utf8 test_wa_lacat.py [--pr-jurnal <dosar cu wa_jurnal.py din PR #1295>]
python -X utf8 test_wa_mentenanta.py
python -X utf8 test_wa_antet.py
python -X utf8 test_mutanti.py
```
Dosarul lacătului vine din `WA_LACAT_TAB_DIR` sau din `wa_lacat_dosar.txt` de lângă modul (pus la instalare; nu e în repo).
