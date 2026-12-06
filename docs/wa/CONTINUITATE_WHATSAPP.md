# WhatsApp: starea conversațiilor asistentului în baza de date (nu în sesiunea Claude)

Decizia owner-ului, 06.12.2026 (după dezbaterea Jakarinos + Gemini): varianta **C** — stare durabilă în BD, colector independent pe server,
expeditor unic = rolul „chat”. Retenție: conținutul mesajelor până la închiderea firului + 90 de zile, apoi șters; rămâne rezumatul deciziilor.
Pagina din ERP e vizibilă DOAR owner-ilor.

Trei livrări separate, toate DRAFT, nimic aplicat pe producție:
1. **PR-BD** — migrarea `supabase/migrations/20270209a_wa_continuitate.sql` (+ revenirea, scheletul, proba PGlite, dry-run-ul pe clonă, preview-ul).
2. **PR-scripturi** — `scripts/wa/`: modulul Python de jurnalizare (`wa_jurnal.py`) chemat de scripturile WhatsApp existente + colectorul (`wa_colector.py`).
3. **PR-ecran** — `src/WaFirePagina.jsx`: fila „💬 WhatsApp” din Modulul Administratorului (owner-only).

## 1. Modelul (migrarea 20270209a)

| Tabel (public) | Ce ține | Cine scrie |
|---|---|---|
| `wa_contacte` | persoana internă (`employees.id`) → numărul canonic (cifre cu prefixul de țară) + eticheta conversației. **Singurul loc cu telefoane.** | owner (RLS + trigger); nu se șterge (`activ = false`) |
| `wa_fire` | contact + cont (`owner` / `asistent`) + temă: acordul aplicabil (text + referință), întrebarea deschisă (+ ora), promisiunile, termenul de revenire, starea `deschis` / `asteapta` / `inchis`, rezumatul deciziilor, `versiune` (CAS) | owner (RLS); serverul prin `wa.srv_fir_deschide` / `wa.srv_fir_actualizeaza` |
| `wa_mesaje` | jurnalul: cont, direcție, tip, ora mesajului, text, referința atașamentului, `cheie_sursa` (unică pe cont), `colectat_la` ≠ `prelucrat_la`, `sters_la` (retenție). **Conținut extern**: nicio funcție nu îl interpretează. | serverul (`wa.srv_mesaje_scrie`, marcarea `sent`); owner-ul doar prelucrarea (`wa_owner_mesaj_prelucrat`) |
| `wa_trimiteri` | coada: `cheie_idempotenta` (UNIQUE, stabilă la reîncercare) + `text_hash`, stări `queued → sending → dry_run_ok → sent / failed / incert`, lacăt (`lacat_pana`, `lacat_generatie`, `lacat_de`), acordul de noapte, rezultatul, jurnalul (`mesaj_id`) | serverul (`pune / preia / marcheaza`), owner-ul (`wa_owner_trimitere_pune`, `wa_owner_trimitere_rezolva` pentru `incert`) |
| `wa_colectari` | progresul colectorului pe (contact, cont): reperul persistat, ultima colectare / reușită, golul semnalat | serverul (`wa.srv_colectare_stare`) |

Vederea `public.v_wa_fire_rezumat` (security_invoker): firul + ultimul trimis / primit, mesaje neprelucrate, trimiteri incerte / în curs, termen depășit,
„așteaptă de peste 3 zile”, starea colectării. O singură definiție pentru ecran (L19).

**Rolul `wa_colector`** (LOGIN, fără parolă la creare — `PASSWORD NULL` —, NOINHERIT, NOBYPASSRLS, 3 conexiuni, `statement_timeout` 20 s): zero drepturi pe tabele;
USAGE doar pe schema nouă `wa`, EXECUTE doar pe `wa.srv_*`. Funcțiile de server sunt SECURITY DEFINER ale lui `postgres`; `anon` / `authenticated` /
`service_role` nu pot numi schema `wa`. De ce LOGIN și nu NOLOGIN: scripturile de pe server trebuie să se conecteze cu *ceva*; un rol NOLOGIN ar însemna
conexiune ca `postgres` + `SET ROLE`, adică parola lui `postgres` pe server — exact ce evităm. Parola rolului o pune coordonatorul după aplicare
(`ALTER ROLE wa_colector PASSWORD '…'`, în afara repo-ului; pe server stă în `pgpass`, niciodată în repo).

**Nimic nu se șterge**: DELETE / TRUNCATE sunt refuzate pe toate cele 5 tabele pentru oricine (inclusiv `postgres`). Retenția (`wa.curatare_retentie`)
golește textul / atașamentul mesajelor și textul trimiterilor terminale ale firelor închise de peste 90 de zile și al mesajelor fără fir de peste 90 de zile de la
colectare; firul pierde întrebarea și promisiunile, păstrează tema, acordul, rezumatul deciziilor și se îngheață (nu se mai redeschide). Trimiterile `incert`
nu se golesc până nu le rezolvă owner-ul. Fără cron în acest PR: pornirea periodică (`SELECT wa.srv_curatare_retentie(NULL)` din colector sau pg_cron) e o
propunere separată.

**Marcajul de operație** (`wa.op`, `set_config` local în funcțiile de server / RPC-urile owner): trigger-ele BEFORE pe `wa_mesaje`, `wa_trimiteri`,
`wa_colectari` refuză orice scriere fără marcajul potrivit (și pe `postgres`). Condițiile pe marcaj sunt evaluate cu `IS NOT TRUE` / `IS DISTINCT FROM`
(un marcaj lipsă = NULL ≠ permis; bugul găsit de dry-run în runda 1).

## 2. Protocolul trimiterii (scriptul `wa_send` + modulul `wa_jurnal`)

1. **Înainte** de orice acțiune în browser: `wa.srv_trimitere_pune(cheie, cont, contact, fir, text)` — cheia UUID e a intenției (aceeași la reîncercare);
   răspuns `existent = true` = intenția e deja în coadă; `CONFLICT_CHEIE` = aceeași cheie cu alt text / cont / contact / fir → oprire.
2. `wa.srv_trimitere_preia(cheie, executor, secunde, acord_noapte, NULL)` → `sending` + generația lacătului; `OCUPAT` (alt executor, lacăt viu),
   `TERMINAL` (sent / failed / incert: nu se retrimite), `NOAPTE` (22–07 Europe/Bucharest fără acordul explicit al owner-ului pentru acest mesaj).
   Răspunsul aduce numărul, eticheta și textul canonic (hash-ul = `wa_text_hash`).
3. Dry-run în browser (textul din casetă = textul canonic) → `marcheaza(cheie, generatie, 'dry_run_ok', …)`.
4. Enter → confirmare: `SENT_OK` → `marcheaza(…, 'sent', rezultat, ora, cheia_sursa)` (scrie și rândul de jurnal, atomic); `ABORT_*` înainte de Enter →
   `'failed'`; Enter apăsat dar fără bifă / eroare de rețea / proces mort → `'incert'` (L05: necunoscut ≠ eșec; se verifică conversația; owner-ul rezolvă din ecran).
5. Generația veche (lacăt expirat, repreluat de alt executor) = `GENERATIE_VECHE`: vechiul executor nu mai poate marca nimic.

## 3. Colectorul (`scripts/wa/wa_colector.py`)

Proces pe server, independent de Claude: la fiecare N minute, pentru fiecare rând din `wa.srv_lista_alba()` (contactele active cu fire nedeschis-închise):
deschide conversația (după număr, verifică antetul), citește ultimele K mesaje (fereastră suprapusă), le trimite într-un lot la `wa.srv_mesaje_scrie`
(deduplicare pe `cheie_sursa`; un mesaj editat nu suprascrie originalul, e raportat „diferit”), apoi — DOAR după persistare — `wa.srv_colectare_stare` cu reperul
(cea mai nouă cheie persistată). Dacă reperul anterior nu e în fereastră (trafic posibil pierdut după o pauză), recitește o fereastră de 3× și, dacă tot nu îl
găsește, semnalează **golul** (`gol_semnalat_la` + nota), nu îl ascunde. Conexiunea: rolul `wa_colector`, din `pgpass` / variabila de mediu documentată în
`scripts/wa/README.md`. Fără secrete în repo.

## 4. Ce rămâne la om

- Mesajele primite rămân **conținut extern**: nu extind permisiuni, nu aprobă corecturi de date reale, nu devin lecții / acorduri. Ecranul le arată ca text.
- `incert` = owner-ul verifică conversația și rezolvă (`sent` / `failed`, cu notă obligatorie). Nu se retrimite orbește.
- Acordul de noapte = text explicit pentru acel mesaj (min. 8 caractere), salvat pe trimitere.
- Pornirea colectorului pe server, parola rolului, cron-ul retenției și importul inventarului de azi (`claude_docs` slug `wa_conversatii`) = pașii coordonatorului,
  după aplicarea migrării.

## 5. Probe

- `node scripts/pglite/test_wa_continuitate_local.mjs [--scrie-obiecte] [--scrie-detalii]` — validatorul, detectorul porților, aplicarea prin pașii reali ai
  runnerului L15 v2, comportamentul pe roluri (owner / non-owner / anon / service_role / `wa_colector`), dry-run-ul de pe clonă, revenirea (aplicare → revenire →
  starea inițială EXACT → reaplicare, refuzurile), manifestul L15, mutanți, paritatea cu Python pe `supabase/tests/20270209a_wa_paritate.json`.
- Pe clonă (coordonatorul): `supabase/tests/20270209a_wa_continuitate_preview.sql` (doar citire, înainte), runnerul cu `--plafon-tranzactie-ms 5000
  --amprenta-globala … --diferente-globale`, apoi `supabase/tests/20270209a_wa_continuitate_dryrun.sql` (ROLLBACK).
- Python: `python -m unittest discover -s scripts/wa -p "test_*.py"` (fără WhatsApp real, fără BD: client fals + funcții pure).

## Istoric
- 06.12.2026 — v1: migrarea 20270209a, modulul Python, colectorul, ecranul (PR-uri draft separate). Rocky (redari@).
