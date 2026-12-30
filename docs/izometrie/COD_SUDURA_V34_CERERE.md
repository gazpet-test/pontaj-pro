# Codul de sudură v3.4 — seria „SCP” (cerere, doar document)

Cerere din lucrul la cartea tehnică Lot 1, 17.12.2026. Fără cod și fără migrare în acest PR: e descrierea feliei pentru sesiunea de programare, pe tiparul `COD_SUDURA_V33.md`.
Repo public: codurile de mai jos sunt forme, nu date.

## Problema
Pachetul final al unui tronson conține două suduri scrise `T4SCP1` și `T4SCP2`, iar buletinele NDT ale lor (PA-UT și PM, aceeași pereche de buletine) le scriu `GAZPET TR4 SCP1`, `GAZPET TR4 SCP2`. Normalizatorul v3.3 le refuză (`format`) în toate formele încercate: `T4SCP1`, `TR4 SCP1`, `GAZPET TR4 SCP1`.
Efecte, aceleași ca la „SX” înainte de v3.3:
- „📥 Import suduri (dosar)” le marchează `indicativ necitit`, blocant — dosarul tronsonului nu se poate reface după înlocuirea pachetului;
- la verificarea buletinelor ies „nepotrivit”; `coduriDinPachete` le numără la „nerecunoscute”.
Importul pachetului nu validează codul, deci pachetul le poate conține; blocajul apare imediat după.

## Regula propusă (de confirmat la cod)
Seria „SCP” se tratează ca seriile existente SA / SW / SR: intră în sufix ca marcaj de serie.

| Scris | Cheie | Serie | Sufix | Afișat |
|---|---|---|---|---|
| `T4SCP1` | `T4S1#SCP` | SCP | `#SCP` | `T4 SCP1` |
| `TR4 SCP1`, `GAZPET TR4 SCP1` | `T4S1#SCP` | SCP | `#SCP` | `T4 SCP1` |
| `T4S1#SCP` (cheia citită înapoi) | `T4S1#SCP` | SCP | `#SCP` | `T4 SCP1` |

- Cheia e diferită de `T4S1` (sudura 1 de pe traseu) — obligatoriu: în același pachet există și `T4S1`.
- Doar cu tronsonul scris (ca la v3.3); forma scurtă `SCP1` rămâne refuzată.
- De hotărât la cod, cu motiv scris: dacă se admit după număr sufixele obișnuite ale seriilor (literă, `/k`, R / R2…R9 ca remediere a aceleiași suduri, NOU / BIS ca sudură nouă). Propunere: aceleași reguli ca la SA / SW / SR, fiindcă o sudură „CP” poate fi remediată sau refăcută ca oricare alta; dacă echipa preferă forma minimă (doar `SCP<nr>` și remedierea R), restul rămân refuzate cu `format`.
- Rămân refuzate: `SC<nr>`, `SP<nr>` (nu sunt serii cunoscute), `SCP` fără număr, `SCP0`.
- Ce înseamnă „CP” nu a fost precizat de CTC („suduri denumite așa”); regula nu depinde de sens.

## Paritate și compatibilitate
- Ramura nouă e disjunctă de v3.3: tot ce se potrivește aici era refuzat până acum. Pe orice alt cod, ieșirea rămâne EXACT v3.3.
- Aceeași regulă în cele trei locuri: SQL `fn_sud_cod_normalizeaza`, Python `scripts/ctc/ndt_import/cod_sudura.py`, JS `src/lib/izoNdt.js` (+ eticheta din `src/lib/izoCoordonate.js`, exportul centralizatorului).
- Probele de la v3.3, extinse: paritatea SQL v3.4 = v3.3 pe seturile existente + un set v3.4; replicile Python / JS = SQL; test de ecran pentru import dosar și verificarea buletinelor.

## Migrarea
Pe tiparul 20270229a: gărzile runnerului, normalizatorul de azi = EXACT v3.3 (md5 verificat), amprenta obiectelor `sud_` / `fn_sud_` identică înainte și după, re-normalizarea doar a rândurilor `nepotrivit` care se citesc altfel (azi: niciun rând cu „SCP” în buletine sau pachete — cele două suduri intră abia cu pachetul final), revenire care refuză cât timp există chei v3.4 în date. Aplicarea doar cu acordul owner-ului; apoi publicarea codului de ecran (citirea fișierelor de dosar se face în browser — migrarea singură nu deblochează ecranul, cum s-a văzut la v3.3).

## Ordinea cu datele
1. v3.4 pe producție + ecranul publicat.
2. Înlocuirea pachetului tronsonului (plan aprobat separat) și, în aceeași zi, re-importul dosarului de suduri.
3. Încărcarea și confirmarea celor două buletine.
Dacă pachetul se înlocuiește înaintea v3.4, dosarul rămâne cu legăturile rupte până la pasul 1.

## Mărime
Mică — o ramură de regulă în trei implementări + probe + migrare cu revenire; aceeași formă de livrare ca v3.3.
