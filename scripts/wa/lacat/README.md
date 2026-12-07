# Lacătul tab-ului WhatsApp pentru uneltele de pe server (r2)

Un singur proces folosește tab-ul WhatsApp al unui cont (owner / asistent) odată. Lacătul e același fișier ca `wa_jurnal.LacatTab`
(colectorul din PR #1295): `<dosar>/wa_tab_<cont>.lock`, deci uneltele și colectorul se exclud reciproc.

| Fișier | Ce face |
|---|---|
| `wa_lacat.py` | modulul folosit de unelte: `ia()`, `pas()`, `final()`, `la_termen()`, `la_termen_jurnal()`; CLI `stare` / `elibereaza-mort` |
| `wa_mentenanta.py` | instalarea / revenirea uneltelor sub garda de mentenanță (`verifica`, `instaleaza`, `revino`) |
| `test_wa_lacat.py` | luare / eliberare, concurență, `.wa_manual`, termenul intern, spargere, compatibilitate cu colectorul |
| `test_wa_mentenanta.py` | enumerarea verificată a proceselor, instalarea, revenirea cu manifest |
| `test_mutanti.py` | fiecare reparație scoasă pe rând trebuie să fie prinsă de testul ei |
| `test_fals/` | Playwright FALS cu „driver” copil (ca node.exe-ul real); nicio conexiune de rețea |

## Garanții (după review-ul Jakarinos r1)
- **Luare atomică**: conținutul complet se scrie într-un temporar propriu, apoi rename fără suprascriere; curățarea e înregistrată înainte de prima scriere.
- **Eliberare verificată**: întâi se opresc procesele copil (driverul Playwright), apoi fișierul se mută sub un nume unic, se verifică octet cu octet și abia apoi se șterge. Eșecul se raportează (stderr + `wa_lacat_erori.log`), nu se ignoră.
- **Termenul intern** (gardianul): anularea și etapa ireversibilă (`pas("enter")`) se decid în aceeași secțiune critică; firul principal se oprește la următorul `pas()` / `final()` / `print`; driverul e oprit înainte de eliberare; callback-urile nu fac I/O, jurnalul și tipărirea au limită de timp.
- **Lacăt rămas de la un proces mort**: implicit doar omul (`elibereaza-mort --amprenta`, decizia B); `WA_LACAT_SPARGE_MORT=1` îl sparge automat. Ambele: titular dovedit mort (și fără proces copil viu), mutex care nu se fură după vechime, ștergere doar a lacătului cu octeții verificați; stare necunoscută = refuz.
- **Instalare / revenire**: marcaj de mentenanță + ambele lacăte, fișierele vechi mutate întâi (o lansare a versiunii vechi nu mai pornește), apoi enumerarea Windows verificată (canar, JSON UTF-8, interpretoare fără linie de comandă = refuz dacă omul nu le acceptă), apoi copiile noi cu sha256. Eșec = revenire „toate noile scoase, apoi vechile la loc”; dacă și revenirea pică, garda rămâne (nicio unealtă nouă nu pornește). Revenirea cere manifestul complet și sha256 pe backup și pe live.

## Teste (Windows, fără WhatsApp, fără Edge)
```
python -X utf8 test_wa_lacat.py [--pr-jurnal <dosar cu wa_jurnal.py din PR #1295>]
python -X utf8 test_wa_mentenanta.py
python -X utf8 test_mutanti.py
```
Dosarul lacătului vine din `WA_LACAT_TAB_DIR` sau din `wa_lacat_dosar.txt` de lângă modul (pus la instalare; nu e în repo).
