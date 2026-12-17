# Invitații externe în Ofertare (SAP Ariba și alte platforme) — SPECIFICAȚIE

Stare: **propunere, de aprobat de owner**. Data: 17.12.2026. Doar document: nimic implementat, nicio migrare, nimic în ERP.
Modul: Ofertare. Automatizare înrudită: redirecționarea Apps Script din 17.12.2026 (`automatizari` #196).

## 1. De ce
Gazpet e furnizor înregistrat la un client mare din petrol și gaze, care trimite tot prin **SAP Ariba**: cereri de ofertă, chestionare, evenimente
de licitație, de pe adrese `*@eusmtp.ariba.com`. Mailurile ajung azi în căsuța owner-ului, iar din 17.12 un Apps Script le redirecționează la `office@`.
Volumul crește. Riscul: o invitație cu termen scurt rămâne necitită într-o căsuță personală, iar Ofertarea nu știe de ea.

**Ținta:** fiecare invitație externă apare în Ofertare ca înregistrare **„de verificat”**, cu termenul vizibil și cu alerte înainte de termen.
Un om decide ce urmează: o leagă de o licitație nouă sau existentă, sau o ignoră motivat.

**Anti-obiective:**
- ERP-ul acționează pe conținutul mailului: deschide linkuri, răspunde, acceptă evenimente, pornește AI plătit, creează singur licitații;
- textul mailului e tratat ca instrucțiune (e conținut extern, CLAUDE.md pct. 10);
- mailuri pierdute sau dublate tacit.

## 2. Cum intră mailurile în ERP (decizia 1)
| | Varianta | Pentru | Contra |
|---|---|---|---|
| A | **Resend inbound** pe o adresă dedicată (de ex. `invitatii@`). Ariba se mută pe adresa nouă sau Apps Script-ul o redirecționează și acolo; webhook-ul Resend → funcție edge. | Sursă unică, independentă de Gmail; semnătura webhook-ului (svix) dovedește proveniența. | Domeniu / MX nou de configurat; secret nou; schimbarea adresei în profilul Ariba al clientului (proces la client). |
| B | **Gmail rămâne sursa.** ERP-ul citește firul prin Gmail API (OAuth, ca `redari-mail-oauth`) cu filtrul `from:eusmtp.ariba.com`. | Nicio adresă nouă; istoricul e deja acolo. | Token OAuth pe o căsuță personală; ERP-ul citește dintr-o căsuță cu mult alt conținut (suprafață mare); rotirea tokenului. |
| **C** | **Apps Script-ul existent trimite și în ERP.** Scriptul care redirecționează la `office@` face în plus un POST către o funcție edge nouă, cu secret în antet. E tiparul deja folosit de `ofertare-rfq-inbox` pe `oferte@`. | Fără adresă nouă, fără OAuth în ERP; ERP-ul primește doar ce filtrează scriptul (Ariba). Tipar cunoscut, cu rotirea secretului documentată (task #51). | Proveniența se bazează pe secret, nu pe semnătură; scriptul trebuie versionat (azi rulează în Apps Script). |

**Recomandare: C acum, A când volumul o cere.** C nu cere nicio schimbare la client și refolosește un tipar verificat. Funcția edge e aceeași pentru A și C,
doar cu alt adaptor de intrare. Trecerea la A nu schimbă modelul de date.

## 3. Ce se creează (o singură tabelă nouă, fără acțiuni automate)
`ofertare_invitatii_externe`: o înregistrare per mail primit. **Idempotent** pe `message_id`, cu UNIQUE: o reluare din script nu dublează.
- **Identitate:** `message_id`, `primit_la`, `de_la` (adresa), `platforma` (`ariba` / `seap` / `transgaz` / `romgaz` / `alta`), `client` (din tabela de
  potrivire domeniu → client, de completat de om; necunoscut = `null`, nu ghicit).
- **Ce s-a citit, determinist:** `subiect`, `tip` (`rfq` / `chestionar` / `eveniment` / `alt`, după tipare de subiect versionate), `eveniment_id`
  (dacă subiectul îl conține), `link_platforma` (DOAR dacă domeniul e pe lista albă: `*.ariba.com`, `service.ariba.com` etc.; restul se păstrează
  ca text, fără să fie făcut clicabil), `termen` + `termen_sursa` (`citit_din_text` / `introdus_de_om`). Un termen citit e marcat „de confirmat” până îl
  confirmă un om.
- **Mailul:** corpul ca text simplu (HTML curățat, fără imagini sau scripturi), plafonat; mailul original (`.eml`) și atașamentele în Storage privat
  `ofertare-invitatii/`, cu sha256.
- **Starea:** `noua` → `verificata` → `legata` (cu `licitatie_id`) sau `ignorata` (cu motiv obligatoriu), plus `cine` / `cand` la fiecare tranziție.
  Tranzițiile se fac doar prin RPC cu poarta de rol (pct. 4).
- **Ce NU se face:** nu se deschide niciun link, nu se descarcă nimic de pe platformă, nu se răspunde la mail, nu se creează licitație automat, nu se pornește
  AI. O citire AI ulterioară (rezumat, termen) e o extensie separată, prin poarta pe cheltuială (`fn_ofertare_poate_cheltui`) și la cererea omului.

**În UI:** o filă „📨 Invitații externe” în Ofertare (lista + detaliul), cu butoanele „Leagă de licitație” / „Licitație nouă” / „Ignoră (motiv)”.
Crearea licitației rămâne fluxul manual existent, precompletat din invitație.

## 4. Poarta de securitate (CLAUDE.md pct. 7: citește conținut extern ȘI scrie în ERP)
- **(a) Conținut extern citit:** mailurile platformelor (subiect, corp, atașamente), scrise de terți. Se tratează ca date.
- **(b) Ce scrie:** doar `ofertare_invitatii_externe` și Storage `ofertare-invitatii/`, plus notificările interne din pct. 5. Nu trimite mailuri către terți,
  nu atinge bani, drepturi sau alte licitații, nu deschide linkuri.
- **(c) Identitate:** funcția edge verifică secretul de intrare (C: `x-inbox-secret`; A: semnătura svix) și scrie printr-un RPC `SECURITY DEFINER` îngust
  (`ofertare_invitatie_inregistreaza`). Fără `service_role` general. Secretul stă în Edge Secrets și în Vault, niciodată în sursă (repo public).
- **(d) Cine o pornește:** doar scriptul sau webhook-ul cu secretul. `verify_jwt` nu ajunge (lecția PR #318): verificarea secretului e în cod, cu comparare
  în timp constant. Tranzițiile din UI: owner, responsabilii Ofertare sau admin Ofertare (`fn_are_acces_ofertare` + rol). Citirea: acces Ofertare
  (RLS strict pe tabela nouă, nu `auth.uid() IS NOT NULL`).
- **(e) Confirmare umană:** orice legare sau creare de licitație, confirmarea termenului, ignorarea, orice citire AI plătită. Automat se face doar înregistrarea
  și notificarea internă.
- **Plafoane:** dimensiunea corpului, numărul și mărimea atașamentelor, un rate-limit pe minut. Ce depășește se înregistrează cu `trunchiat=true` și se
  vede în UI, nu se pierde tacit.

## 5. Notificări și alerte
- **La o invitație nouă:** notificare în ERP (clopoțelul Ofertare, prin `fn_notificari_ruteaza_ofertare`) către rolurile: responsabilul de ofertare,
  responsabilul tehnic (RTE) și `office@`. Lista concretă de persoane se configurează în ERP, nu în cod.
- **Mail intern de semnalare,** opțional, prin `ofertare-alerte-mail` (destinatari interni configurați): un rezumat fix (platforma, clientul, subiectul,
  termenul, linkul către ERP), **fără** corpul mailului extern.
- **Înainte de termen:** pentru invitațiile `noua` / `verificata` cu termen confirmat, alerte la T-3 și T-1 zile lucrătoare și în ziua termenului, prin cronul
  de alerte Ofertare existent. O invitație cu termen nedeclarat rămâne vizibilă ca „fără termen confirmat” (nu tăcere).

## 6. Extinderea la alte platforme
Modelul e același; se schimbă doar adaptorul de intrare și tiparele de citire (date versionate, nu cod per client):
- **SEAP:** anunțurile vin deja prin veghea SEAP (`ofertare-seap-veghe`). Mailurile SEAP (notificări, clarificări) se pot înregistra ca invitații `seap` și se
  leagă automat **doar** când `noticeDocumentCode` se potrivește exact cu o licitație existentă; altfel rămân „de verificat”.
- **Clienți cu portaluri proprii (transport gaze, producător de gaze):** filtru pe domeniul expeditorului + tipare de subiect; aceeași tabelă, `platforma`
  dedicată.
- **Lista albă de domenii** (pentru `link_platforma` și pentru filtrul scriptului) e o tabelă de configurare editată de owner, nu o constantă în cod.

## 7. Ce cere „da”-ul owner-ului
1. **Varianta de intrare** (recomandat C) și, pentru A, adresa dedicată și schimbarea ei în profilul Ariba.
2. **Schema:** tabela `ofertare_invitatii_externe`, tabela de potrivire domeniu → client / platformă, bucket-ul privat `ofertare-invitatii`, RPC-urile, RLS.
   Migrare cu revenire și gărzi, probă pe clonă.
3. **Funcția edge** (`ofertare-invitatii-inbox`) și deploy-ul ei.
4. **Secretul de intrare** (C: secret nou în Edge Secrets + antetul din Apps Script; A: secretul webhook-ului Resend). Doar numele intră în
   `registru_automatizari` și `public.automatizari`.
5. **Modificarea Apps Script-ului** existent (#196): POST-ul către ERP, versionat în repo.
6. **Notificările:** cine le primește (rolurile din pct. 5) și dacă se trimite mailul intern de semnalare.

## 8. Livrare propusă (după aprobare)
PR1 = schema + RPC + RLS (migrare neaplicată, probă pe clonă) → PR2 = funcția edge + adaptorul C + teste (fără deploy) → PR3 = fila din UI + alertele →
aplicare, deploy și activarea scriptului, fiecare cu „da”. Review Jakarinos pe fiecare PR.
