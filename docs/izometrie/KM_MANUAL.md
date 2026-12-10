# KM manual

Pozitia manuala este ancora randului; lungimea acelui rand nu se adauga inca o data. Primul rand manual inlocuieste si km_start. Un separator ramane NULL si ignora manualul. Daca km_start este NULL, toate pozitiile calculate raman NULL.

Garda fn_izo_flux_garda ramane neschimbata: in fluxul de montaj clientul nu poate edita nicio coloana executie_tevi, inclusiv lungime_m si coloana noua. Scrierile interne de legare/dezlegare compara imagini in care coloana noua nu se schimba. Conform brief-ului, in productie un singur tronson are flux_montaj.

Revenirea trebuie sa blocheze tabelul si sa refuze daca exista pozitii manuale. Dumpul necesar pentru a restaura exact corpurile vechi este inaccesibil in acest mediu; revenirea nu este livrata. E2, stampilele, ACL si manifestul L15 trebuie verificate de Claude pe clona; postconditia cere porti verzi si refuza altfel. Nu se afirma ca aplicarea reuseste.

## Raport L01-L25

- L01, L02, L03, L04, L05, L06: n/a.
- L07: garda existenta neschimbata; verificarea in clona ramane necesara.
- L08, L09, L10, L11, L12, L13: n/a.
- L14: migrarea cere runner tranzactional si verifica postconditii; revenirea si testul apply/rollback/reapply lipsesc.
- L15: garda de amprenta globala si manifest pregatite; diferentele si portile nu sunt verificate pe clona.
- L16, L17: n/a.
- L18: erorile de postconditie opresc tranzactia.
- L19: paritatea fara manual nu a fost testata.
- L20: caile legitime nu au fost testate.
- L21, L22, L23, L24: n/a.
- L25: dryrun si PGlite nu au fost livrate sau rulate. Nu s-au rulat baze de date, npm, npx, teste ori Git.

Fisiere pregatite: migrarea 20270219a, manifestul L15, .gitattributes si testul de selectie a plafonului. Livrarea este incompleta: lipsesc revenirea exacta, dryrun si PGlite cu mutanti. Nu aplicati pana la completare si validare pe clona.