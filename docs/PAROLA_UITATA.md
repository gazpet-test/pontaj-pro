# „Am uitat parola” (ERP + Chat Web Gazpet)

Fără migrări, fără funcții edge, fără secrete noi. Codul: `src/parola/` + legăturile din `src/App.jsx` (intrare, ruta `/parola-noua`,
„Schimbă parola”), `src/chat/ChatWebApp.jsx` (intrarea chat-ului), `src/main.jsx` / `src/chat/chatMain.jsx` (primul import) și scriptul
din `<head>` al `index.html` / `chat.html`.

## Fluxul

1. **Cererea** (ecranul de intrare din ERP și din `/chat/`): „Am uitat parola” → adresa de email → `resetPasswordForEmail(email, { redirectTo })`.
   - `redirectTo` = `ORIGINE_ERP/parola-noua` (cu `?din=chat` când cererea vine din chat); pe preview / local = originea curentă.
   - Răspunsul afișat e MEREU același: „Dacă adresa are cont, primești un mail în câteva minute. Uită-te și în Spam.” Excepții: limita
     de ritm (429) și internetul căzut (fără răspuns: „nu știm dacă a ajuns”). Orice altă eroare a serverului = același text neutru.
   - Pauză de 60 s între cereri pe același dispozitiv (păstrată la reîncărcare și între file; numărată pe ceasul intern al paginii,
     deci nu o schimbă mutarea orei telefonului; merge și fără stocare în browser). Conturile de portal (`@teren.gazpet.ro`, PIN) primesc
     un mesaj că intră cu PIN; nu se trimite nimic.
2. **Linkul din mail** duce la `/parola-noua#token_hash=…&type=recovery`.
   - Fragmentul (`#…`) nu ajunge la server, în jurnalele Vercel sau în antetul Referer.
   - Scriptul clasic din `<head>` (rulează înaintea oricărui modul) mută fragmentul în memorie și curăță adresa; `parolaLogica.js`
     decide (link de recuperare → memorie + `/parola-noua`; altceva → fragmentul înapoi). Motiv: la build, Rollup pune clientul Supabase
     într-un pachet comun evaluat ÎNAINTEA pachetului de intrare, deci ordinea importurilor din `main.jsx` nu ajunge singură.
     Sentry pornește după, pe adresa curată.
   - Linkul NU consumă nimic la deschidere: codul se verifică abia la „Continuă” (`verifyOtp({ token_hash, type: 'recovery' })`), deci
     scanerele de mail care deschid linkurile nu-l ard.
3. **Parola nouă**: de 2 ori, minim 8, „Arată parola”; aceleași reguli și texte ca „Schimbă parola” (`valideazaParolaNoua`, folosit și
   de `ChangePasswordModal`). După salvare: ieșire de pe toate dispozitivele (`signOut({ scope: 'global' })`; pe acest dispozitiv, dacă
   ERP-ul era deschis pe același cont, iese și el) și înapoi la intrare cu „Parola a fost schimbată”.

## De ce așa (fluxul clientului)

- Clientul aplicației folosește fluxul **implicit** (implicitul supabase-js). **PKCE nu e potrivit**: verificatorul stă în browserul care
  a cerut linkul, deci linkul deschis pe alt dispozitiv (cerut pe calculator, deschis pe telefon) ar pica.
- **`token_hash` + `verifyOtp` la apăsarea unui buton** (ales): merge pe orice dispozitiv, nu e consumat de scanere, iar sesiunea apare
  doar în clientul paginii.
- Sesiunea de recuperare stă într-un **client separat, doar în memorie** (`clientRecuperare.js`: fără localStorage, fără reîmprospătare,
  fără citirea adresei). Reîncărcarea, altă filă sau tasta înapoi nu deschid ERP-ul sau chat-ul cu ea; pagina fără link arată
  „Deschide linkul primit pe mail” + „Trimite alt link”.
- Compatibilitate: dacă șablonul de mail rămâne cel implicit (`{{ .ConfirmationURL }}`), Supabase întoarce sesiunea în adresă
  (`#access_token=…&type=recovery`); ea e preluată la fel (în memorie, doar după „Continuă”), dar acel link poate fi consumat de scanere.
- Conturile dezactivate rămân dezactivate: verificarea e refuzată de server („Contul nu este activ”). Conturile de portal nu primesc
  parolă de aici.

## Setările Supabase (le face sesiunea coordonatoare, cu acordul owner-ului)

**Authentication → URL Configuration → Redirect URLs**, adăugate EXACT (fără stele pe domeniu):

```
https://pontaj-pro-sooty.vercel.app/parola-noua**
http://localhost:4173/parola-noua**
http://localhost:5173/parola-noua**
```

Pentru o probă pe un preview Vercel se adaugă temporar adresa EXACTĂ a acelui preview (`https://<preview>.vercel.app/parola-noua**`) și
se scoate după probă. Site URL rămâne `https://pontaj-pro-sooty.vercel.app`.

**Authentication → Email Templates → Reset Password**

Subiect:

```
Resetarea parolei contului Gazpet
```

Conținut:

```html
<h2>Resetarea parolei</h2>
<p>Ai cerut o parolă nouă pentru contul Gazpet {{ .Email }}.</p>
<p><a href="{{ .RedirectTo }}#token_hash={{ .TokenHash }}&type=recovery">Alege parola nouă</a></p>
<p>Linkul merge o singură dată și expiră după o oră. Dacă nu ai cerut tu, ignoră acest mail: parola rămâne aceeași.</p>
<p>Gazpet Instal</p>
```

Verificări înainte de pornire: SMTP propriu activ (Authentication → SMTP Settings; cu serverul implicit Supabase mailurile pleacă doar
către membrii echipei și foarte rar), limita „emails per hour” potrivită (Authentication → Rate Limits), „Email OTP Expiration” = 3600 s
(altfel se schimbă „o oră” din text).

## Teste

- `src/parola/parolaLogica.test.js`: fragmentul, preluarea din adresă, scriptul din `<head>` (paritate cu modulul pe un tabel de cazuri),
  ordinea de pornire, `redirectTo`, mesajele, pauza, regulile parolei, clientul separat cu biblioteca supabase-js REALĂ pe o rețea falsă
  (corpurile cererilor, fără PKCE, nimic scris în localStorage).
- `src/parola/parola.dom.test.jsx` (jsdom): formularul, pagina `/parola-noua` (toate stările), intrarea din Chat Web.
