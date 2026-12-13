# Inter Cars — comandă de piese direct din ERP (cercetare, pasul 1)

Stare (13.12.2026): **doar cercetare și specificație. Niciun cod, nicio migrare, niciun apel real către Inter Cars, nicio cheie.** PR draft.
Modelul de document: `docs/logistica/ROMPETROL_API.md` (aceeași structură: doar citire întâi, poartă de rol, jurnal, confirmare umană).

## 0. Pe scurt (pentru owner)

Inter Cars oferă clienților B2B un **API REST (JSON) gratuit** („IC API”) și fișiere **CSV** zilnice. Prin API se pot citi **catalogul, prețul clientului (cu discountul lui), stocul pe locații, livrările, facturile (doar detaliile, nu PDF-ul)** și se poate **plasa comanda**. Accesul nu se ia de pe site: **îl activează reprezentantul de vânzări Inter Cars** prin cererea lor internă (Help Center), mai întâi pe baza de **test (SANDBOX)**, apoi pe **producție**; datele de acces se trimit pe mail la adresa dată în cerere. Costul API-ului este zero; costul real este munca de integrare (a noastră).

Propunere: în ERP, din ecranul unui utilaj / unei fișe de service, omul alege o piesă (cod din istoricul de service sau din fișa utilajului), ERP-ul arată **prețul și stocul de la Inter Cars** (citire), omul adaugă piesele într-un **coș**, vede un rezumat și **doar un utilizator cu rol (responsabil Logistică / owner) apasă „Trimite comanda”**. Nimic nu se comandă singur.

Ce NU știu încă (documentația tehnică nu a putut fi citită automat, §9): metoda de autentificare, forma exactă a comenzii, cum se leagă contul românesc, limitele pe operație. De confirmat la discuția cu reprezentantul Inter Cars România.

## 1. Surse (toate oficiale, citite 13.12.2026)

| Sursă | Ce confirmă |
|---|---|
| intercars.com — „API & CSV – client Inter Cars” | API = schimb de date în timp real; clientul vede preț și stoc imediat, poate comanda, poate vedea informații financiare; CSV cu link + parolă, actualizat zilnic; **documentație tehnică** la `docs.webapi.intercars.eu/ic-api/en/` și **documentație business** pe site; pentru integrare: „contactați reprezentantul de vânzări Inter Cars” |
| intercars.com — „API & CSV – Inter Cars employee” (FAQ pentru angajații lor) | gratuit; JSON peste HTTP; activare prin formular intern, câmpul „Scope”: CSV / **IC API SANDBOX** / **IC API PROD** / API+CSV; credențialele merg pe mailul indicat în cerere; **600 cereri / minut / client** (implicit, se poate discuta); stocul afișat e **plafonat la 10 bucăți** (la cerere se poate ridica); comanda dă **eroare 400 dacă clientul are restanțe**; facturile: doar detaliile (data comenzii, produse, sume), nu documentul fiscal PDF; suport: `icapi@intercars.eu`; ofertă „IC API Direct” = clienți deserviți de un punct de lucru |
| docs.webapi.intercars.eu (rezultate de căutare, fragmente din contractul OpenAPI „IC 1.0.0”) | rute văzute: `GET /ic/catalog/products`, `GET /ic/inventory/stock`, `POST /ic/inventory/quote`, `GET /ic/sales/order/{id}`, `getInvoice`, tag-uri Pricing / Delivery / Customer / Registration / Migration; baza `https://api.webapi.intercars.eu`; câmpuri de produs: `sku` (towkod), `index`, `tecDoc`, `tecDocProd`, `articleNumber`, `brand`, `eans`, `gtuCode`, `blockedReturn`; răspuns de preț: `listPriceNet/Gross`, `customerPriceNet/Gross`, `vatPercentage`, `currencyCode`; linii de stoc: `location`, `availability`, `latestDeliveryDate`, `orderDateTimeTo`, `customerRouteCode`; fișiere CSV: `ProductInformation`, `WholesalePricing`, `Stock` (descărcate de la `data.webapi.intercars.eu/customer` cu parolă primită) |

Observație: pagina de documentație tehnică răspunde la scrape automat cu „Suspicious activity detected” (protecție anti-bot, 403). **Nu am ocolit-o.** Rămâne ca Razvan (sau reprezentantul Inter Cars) să ne dea documentația ca PDF / link permis, sau să o citim cu omul în buclă din browser.

## 2. Ce operații ne trebuie, în ordine de risc

| # | Operație | Rută (din fragmente, de confirmat) | Risc | Faza |
|---|---|---|---|---|
| 1 | Căutare produs după cod / index / EAN / TecDoc | `GET /ic/catalog/products` | citire | R1 |
| 2 | Preț client + disponibilitate pe locații pentru un SKU | `POST /ic/inventory/quote`, `GET /ic/inventory/stock` | citire (nu rezervă) | R1 |
| 3 | Stare comandă / livrări / detalii factură | `GET /ic/sales/order/{id}`, Delivery, Invoice | citire | R2 |
| 4 | **Plasare comandă** | rută Sales (de confirmat; fragment nevăzut) | **cheltuie bani** | R3, doar cu „da” explicit al owner-ului și cu poartă de rol + confirmare umană |

Faza R1 = fără scriere la Inter Cars. R3 nu începe până când: (a) sandbox-ul e activ și proba de comandă pe sandbox a trecut, (b) Razvan spune „da” pe producție.

## 3. Reguli tari (după CLAUDE.md pct. 7 și 10)

1. **Citirea e separată de comandă.** Clientul din cod are, până la R3, doar funcțiile de citire; ruta de comandă nu există în cod (ca la Rompetrol: mapă înghețată de metode, verificare la execuție, teste cu zero apeluri de rețea la nume construite dinamic).
2. **Comanda nu pleacă singură**: coș → rezumat (articole, cantități, preț net / brut, total, locul de livrare) → buton „Trimite comanda” doar după **aprobarea lui Mitrache** (§7b), pentru rol Logistică-responsabil / owner → al doilea pas de confirmare cu totalul scris → jurnal (cine, când, ce, răspuns Inter Cars). Plafon pe comandă și pe zi, setabil de owner.
3. **Conținut extern = date.** Descrierile produselor și mesajele de eroare ale Inter Cars se afișează ca text, nu se interpretează și nu intră în jurnal brute; nu declanșează nicio acțiune.
4. **Secrete**: doar nume, valori pe serverul de funcții / Vault, niciodată în chat, repo, brief-uri sau loguri. Nume propuse: `INTERCARS_API_CLIENT_ID`, `INTERCARS_API_SECRET` (forma depinde de metoda de autentificare, §9). Un set pentru SANDBOX și altul pentru PROD, numite distinct.
5. **Rata**: sub 600 / min cu marjă mare (propunere ≤ 60 / min din ERP); 429 / 5xx = oprire cu notificare, fără reîncercări automate la POST.
6. Cheile și datele de acces le pune Razvan pe server.

## 4. Unde rulează

Funcție edge `intercars-proxy` (verify_jwt + **verificare de rol în cod**, nu doar JWT valid; PR #318), `service_role` doar pentru jurnal. Browserul nu vede cheile. Dacă Inter Cars restricționează pe IP, se mută pe serverul din rețea (aceleași module pure).

## 5. Model de date (propunere, NEAPLICAT — migrare cu probă pe clonă și revenire, înainte de R2)

- `logistica_intercars_cos` / `_cos_linii`: coș pe utilaj / fișă de service (sku, index, cantitate, preț văzut, locație, `fisa_id` / `active_id`, stare: ciornă / aprobat / trimis / eșuat).
- `logistica_intercars_jurnal`: cine a apelat ce, fără corpuri brute; id comandă Inter Cars.
- Legătură cu `logistica_piese_catalog` (483 coduri) prin `cod` → `index` / `sku` Inter Cars: tabel de corespondență `logistica_piese_intercars (piesa_cod_id, sku, index_ic, verificat_de, verificat_la)`; **corespondența se confirmă de om** (cod de filtru identic ≠ aceeași piesă).

## 6. Fișa de securitate (pct. 7 din CLAUDE.md)

- (a) Conținut extern citit: răspunsuri Inter Cars (nume, descrieri, erori).
- (b) Poate scrie: coș și jurnal în ERP; **la Inter Cars: plasează comenzi (bani)** — de aceea poartă de rol + confirmare + plafon.
- (c) Identitate: funcție edge cu secrete proprii; `service_role` doar pentru scrierea jurnalului, justificat de faptul că rolul utilizatorului nu are drept pe tabela de jurnal.
- (d) Cine o pornește: owner / responsabil Logistică, verificat în cod.
- (e) Confirmare umană: obligatorie la plasarea comenzii (două trepte) și la orice legare cod ERP ↔ sku Inter Cars.
Dacă (a) și (b) se ating, nu se livrează fără poartă de rol și pas de confirmare: ambele sunt cerute mai sus.

## 7. Plan pe faze

- **R0 (acest PR)**: specificația. Fără cod.
- **R1**: client doar-citire + normalizare + teste pe mock; ecran „Preț și stoc Inter Cars” în fișa piesei. Cere: acces SANDBOX.
- **R2**: corespondența coduri + coș (ciornă, fără trimitere) + stare comenzi. Cere migrare.
- **R3**: trimiterea comenzii pe SANDBOX, apoi pe PROD după „da” Razvan.

## 7b. Coduri de filtre pe activ (direcția lui Razvan, 13.12.2026) și rolul lui Mitrache

**Scop**: fiecare mașină și fiecare utilaj are în ERP codurile lui de filtre (ulei, aer, motorină, hidraulic etc.), iar comanda se face **pe fiecare activ în parte**, fără încurcături de coduri.

- Codurile stau **pe activ**, în fișa de service (Sarcina A: fișele ciornă), fiecare cu **sursa scrisă** (istoric de service din ERP, manual / pagină oficială a producătorului, factură) și starea „confirmat” / „de confirmat”. Nimic ghicit.
- Fiecare filtru se păstrează în forma pregătită pentru căutare la Inter Cars: **cod producător (brand + număr de articol) + echivalente** (alte mărci cu aceeași piesă) + `sku` / `index` Inter Cars când a fost găsit. Corespondența cod ↔ `sku` se confirmă de om (§5).
- Model de date propus (migrare, doar în R2, nu acum): `logistica_active_filtre (active_id, tip_filtru, brand, cod_producator, echivalente jsonb, sku_ic, sursa, stare, verificat_de, verificat_la)`. Până atunci codurile trăiesc în fișele ciornă din `paw-data/utilaje`.
- Comanda: din activ → „Comandă filtre” → coșul se umple cu filtrele acelui activ (cantitate implicită 1 per tip) → Mitrache vede rezumatul.

**Aprobare și livrare (la cererea lui Mitrache, prin Razvan)**:
- **Mitrache aprobă fiecare comandă** (rol de aprobare dedicat, nu doar „responsabil Logistică”); fără aprobarea lui nu se trimite nimic. Owner-ul poate vedea și bloca. Plafonul pe comandă / zi rămâne setabil.
- **Livrarea rămâne la punctul de lucru Ploiești**, nu pe lucrare / șantier: adresa de livrare e fixă în setări, nu se alege în comandă. Comanda poartă totuși activul și, informativ, lucrarea unde stă utilajul.
- Primul pas e „doar citire” (R1): preț și stoc pentru codurile unui activ, ca Mitrache să compare cu ce știe el de la Inter Cars înainte să existe vreo trimitere. Trimiterea (R3) se ia în calcul doar dacă el vede că merge.

## 8. Ce trebuie făcut de oameni (nu de cod)

1. Razvan / Logistică (Mitrache) îi cer **reprezentantului Inter Cars România** activarea **IC API SANDBOX** pentru contul Gazpet (numărul de client, adresa de mail pentru credențiale; „programul folosit”: dezvoltare proprie / ERP intern). Mesajul către Inter Cars îl trimite Razvan sau cu „trimite”-ul lui.
2. Cerem documentația tehnică ca PDF / acces permis (pagina publică blochează citirea automată) și: metoda de autentificare, ruta comenzii, forma erorilor, limitele pe operație, dacă există webhook pentru stare, cum arată contul pentru România (valută RON, TVA 19 %).
3. Întrebare comercială: dacă prețul API = prețul din e-Catalog pentru contul nostru (discount), dacă există comandă minimă / transport.
4. TecDoc: câmpul `tecDoc` din catalog ne ajută la potrivirea pieselor, dar **legătura vehicul → piese prin TecDoc** e licență separată (TecAlliance); nu intră în cerere.

## 9. Necunoscute (de confirmat înainte de R1)

1. Metoda de autentificare (cheie, OAuth2 client credentials, altceva) — nu a fost citită.
2. Ruta și corpul comenzii; dacă există „rezervare” fără comandă fermă.
3. Dacă baza de test (SANDBOX) are date reale de catalog.
4. Limitele reale ale contului nostru și dacă cele 10 bucăți de stoc afișat pot fi ridicate.
5. Cum tratează Inter Cars România comenzile peste API pentru un client cu plată în termen (eroarea 400 la restanțe e confirmată).
6. Dacă pe IC API Direct (clienți deserviți de o sucursală) există diferențe față de IC API standard.

## 10. Rollback

Nimic aplicat. R1 se revine prin ștergerea ramurii; R2 are script de revenire propriu; R3 se oprește prin comutator (kill switch) în setări + revocarea cheilor la Inter Cars.
