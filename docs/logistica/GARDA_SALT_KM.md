# Garda la saltul de km / ore la alimentare (TKT-2026-0413)

Stare: PR draft, migrarea `20270308a` NEAPLICATĂ. Corectura alimentării greșite din 18.12.2026 și a valorii de pe utilaj o face separat
coordonatoarea, cu „da”-ul owner-ului (nu e în acest PR).

## Problema

- O alimentare scrisă de mână a avut 335.298 km în loc de ~226.000. Trigger-ul `trg_alimentari_sync_active_km_ore` urcă
  `logistica_active.km_actuali` la ORICE valoare mai mare, pe orice cale (ecranul din birou, importuri, QR, rezervorul de șantier), deci
  utilajul a rămas cu 335.298 km.
- Verificarea din ecran (TKT-2026-0380) folosea un prag mare (80.000 km) față de mediana citirilor, iar omul putea confirma; pe QR, șoferul
  confirma singur.

## Regula (varianta owner-ului: avertizare + confirmare, nu blocare)

- Citirea de la alimentare (km / ore) se compară cu valoarea **de pe utilaj** (`km_actuali` / `ore_functionare_actuale`).
- E **suspectă** dacă e mai mică decât ea sau mai mare cu peste **3.000 km / 300 h**. Fix pe prag = obișnuită. Utilajul fără valoare (gol / 0)
  nu se judecă (prima citire devine valoarea).
- O singură definiție: în BD `fn_km_ore_garda_praguri()` + `fn_km_ore_citire_suspecta()`, în ecran `GARDA_ACTIV` +
  `citireSuspectaFataDeActiv()` din `src/lib/citiriBord.js` (paritate testată pe 150 de cazuri).

## Ce face BD (migrarea 20270308a, pe toate căile)

| Situația | Marcajul pe alimentare | Utilajul |
| --- | --- | --- |
| citire obișnuită | — | urcă (ca înainte, doar valori mai mari) |
| suspectă, confirmată explicit de un utilizator logat (birou) | `confirmata` (+ cine, când — puse de BD) | urcă |
| suspectă, neconfirmată (QR, funcții edge, importuri, salvare fără confirmare) | `de_verificat` (+ motivul) | **NU** urcă |

- Marcajul îl pune trigger-ul `trg_alimentari_garda_citire` (BEFORE); nu se poate scrie sau șterge direct. Se schimbă doar când se schimbă
  citirea (utilaj, km, ore) sau când biroul confirmă o citire `de_verificat` (rejudecată față de valoarea de ACUM a utilajului).
- Plasa: funcția de sincronizare reverifică saltul sub lock-ul rândului utilajului; un salt peste prag urcă doar `confirmata`. Așa nici rândurile
  vechi greșite (dinainte de migrare, nemarcate) nu mai urcă valoarea la o editare, după ce a fost corectată.
- Trigger-ul vechi de anomalii (`anomalie_confirmata`) și 20270306a (km / ore din bord) rămân neatinse.

## Ecran

- **Logistică** (formularul de alimentare, introducerea în masă, împărțirea pe bon, editarea, alocarea „fără QR”, importul Excel): mesajul
  „Kilometrajul pare greșit: X față de Y pe utilaj …”, cu confirmare explicită. Confirmat → rândul pleacă cu `citire_bord_stare = 'confirmata'`
  (doar dacă coloana există; înainte de migrare cererea rămâne cea veche).
- **Importul Rompetrol**: întreabă la fel, dar nu trimite confirmarea; citirile suspecte rămân „de verificat” (textul o spune).
- **Arhiva alimentărilor**: eticheta „⚠️ km / ore de verificat” pe rând (motivul la mouse).
- **Editarea alimentării**: caseta „Km / ore de verificat” cu motivul și butonul „✓ Cifra e corectă — actualizează utilajul” (CAS pe starea și
  citirea văzute; dacă rândul s-a schimbat între timp, nu scrie nimic). Dacă cifra e greșită, se corectează și se salvează.
- **Pagina QR**: avertismentul apare de la 3.000 km / 300 h față de valoarea de pe utilaj și îi spune șoferului că biroul verifică cifra.
  Funcția edge `qr-alimentare-submit` NU se schimbă (BD face marcajul), deci nu e nevoie de deploy.

## Ordinea livrării

1. Migrarea `20270308a` (proba pe clonă: aplicare → revenire → reaplicare; o face coordonatoarea).
2. Ecranul (merge-ul PR-ului). Ecranul merge și înainte de migrare (sonda coloanei), dar abia după migrare utilajul nu mai urcă din citirile
   neconfirmate.
3. Separat: corectura alimentării din 18.12 și a `km_actuali` al utilajului (preview → „da” → aplicare).

## Revenire

`supabase/revenire/20270308a_logistica_garda_salt_km_ROLLBACK.sql`: pune la loc funcția veche (verbatim), scoate trigger-ul, funcțiile, CHECK-ul
și coloanele. Refuză dacă există deja marcaje (nu le pierde în tăcere): atunci coordonatoarea exportă lista și decide separat.

## Limite cunoscute

- Un utilaj fără alimentare de mult timp poate avea legitim peste 3.000 km de la ultima citire: biroul confirmă (pe QR rămâne „de verificat”
  până la confirmare, iar utilajul nu urcă până atunci).
- Dacă `km_actuali` e deja greșit în sus (ex. urcat de EvoGPS înainte de 20270306a), citirile reale apar „sub valoarea de pe utilaj” până la
  corectura valorii de pe utilaj (ajustarea manuală).
- Citirile `de_verificat` rămân citiri de bord pentru regula din 20270306a („cel mai greu șir”), care le judecă separat.

## Probă

`npm install --prefix .tmp/pglite @electric-sql/pglite@0.4 && node scripts/pglite/test_logistica_garda_salt_km_local.mjs`
(t0 aplicare / refuzuri, t1 catalog și drepturi, t2 comportament pe toate căile + paritate cu JS, t3 revenire, t4 14 mutanți + martor).
Teste ecran: `src/lib/citiriBord.test.js`, `src/lib/qrCitireBord.test.js`, `src/alimentariAlocare.test.js`, `src/QrUtilajPage.test.jsx`.
