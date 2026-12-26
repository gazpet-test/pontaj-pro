// Drepturile pe acțiunile din meta-publish (F01, auditul edge 09.12.2026). Aceleași reguli ca ecranul Marketing (src/Marketing.jsx)
// și ca baza (funcțiile fn_marketing_poate_* din migrarea 20270315a):
//   - vede (status, analiza)                = owner sau intrare EXPLICITĂ pe modulul 'marketing' (orice nivel);
//   - editează (genereaza)                  = owner sau nivel editor / admin pe 'marketing';
//   - aprobă / publică (publica, verifica, confirma) = (owner sau marketing_aprobatori) ȘI drept de editare;
//   - publica_programate                    = cron (antetul x-marketing-secret) sau owner.
// Secretul cron autorizează DOAR publicarea programată (nu generare, nu publicare manuală, nu analiză).
// Decizia se ia ÎNAINTEA oricărei ramuri (inclusiv citirea tokenului Meta) — fail closed.
export type Drepturi = { cron: boolean; owner: boolean; nivel: string | null; aprobator: boolean }
export type Verdict = { ok: true } | { ok: false; status: 403; error: string }

export const ACTIUNI = ['status', 'analiza', 'genereaza', 'publica', 'verifica', 'confirma', 'publica_programate'] as const

export function poateEdita(d: Drepturi): boolean {
  return !d.cron && (d.owner || d.nivel === 'editor' || d.nivel === 'admin')
}
export function poateAproba(d: Drepturi): boolean {
  return !d.cron && (d.owner || d.aprobator) && poateEdita(d)
}

export function decideActiune(actiune: string, d: Drepturi): Verdict {
  const refuz = (error: string): Verdict => ({ ok: false, status: 403, error })
  if (d.cron) return actiune === 'publica_programate' ? { ok: true } : refuz('secretul cron autorizează doar publicarea programată')
  if (actiune === 'publica_programate') return d.owner ? { ok: true } : refuz('doar cron/owner')
  // de aici: utilizator cu JWT; fără modul (și fără owner) nu trece de nicio acțiune
  if (!d.owner && !d.nivel) return refuz('fără acces la modulul Marketing')
  if (actiune === 'status' || actiune === 'analiza') return { ok: true }
  if (actiune === 'genereaza') return poateEdita(d) ? { ok: true } : refuz('doar editorii Marketing pot genera textul')
  if (actiune === 'publica') return poateAproba(d) ? { ok: true } : refuz('doar aprobatorii pot publica')
  if (actiune === 'verifica' || actiune === 'confirma') return poateAproba(d) ? { ok: true } : refuz('doar aprobatorii pot verifica publicarea')
  // acțiune necunoscută: răspunsul 400 vine din handler, dar tot după poartă
  return { ok: true }
}

// Stările în care textul se poate (re)genera: ciornă sau eroare (ca butonul „Rescrie cu AI”). O postare aprobată
// trebuie întâi trimisă înapoi în ciornă de un om; generarea nu schimbă textul unei postări aprobate / programate / publicate.
export const STARI_EDITABILE = ['ciorna', 'eroare'] as const
export const editabila = (status: unknown) => (STARI_EDITABILE as readonly string[]).includes(String(status))

// Publicarea o singură dată (20270315a): după ce cererea a plecat spre Facebook, doar un refuz DETERMINIST dovedește că nu s-a publicat
// nimic: HTTP 4xx + obiect de eroare Graph cu `code` numeric dintr-o listă albă (parametri / token / permisiuni / politică / duplicat), fără
// `is_transient`. Orice altceva (timp depășit, rețea, 5xx, corp de necitit, eroare fără cod, cod necunoscut sau tranzitoriu, limită de
// apeluri) = NECUNOSCUT: postarea trece în „de_verificat” și NU se retrimite orbește (omul verifică pagina). r1 Jakarinos P1-1.
//   10 / 200–299 = permisiune; 100 = parametru invalid; 102 / 190 = sesiune / token invalid; 104 = semnătură / token lipsă;
//   368 = blocat de politica Facebook; 506 = postare duplicat.
const CODURI_REFUZ_SIGUR = new Set([10, 100, 102, 104, 190, 368, 506])
export function raspunsSigurRefuzat(httpStatus: number, eroare: unknown): boolean {
  if (!(httpStatus >= 400 && httpStatus < 500)) return false
  if (!eroare || typeof eroare !== 'object' || Array.isArray(eroare)) return false
  const e = eroare as Record<string, unknown>
  if (e.is_transient === true) return false
  const cod = e.code
  if (typeof cod !== 'number' || !Number.isInteger(cod)) return false
  return CODURI_REFUZ_SIGUR.has(cod) || (cod >= 200 && cod <= 299)
}
// Id-urile Graph citite de pe pagină sunt conținut EXTERN: intră într-un filtru PostgREST doar dacă au forma unui id Graph (L13).
export const ID_GRAPH = /^[0-9]{1,30}(_[0-9]{1,30})?$/
// O încercare rămasă „in_publicare” mai mult de atât (funcția oprită la jumătate) trece în „de_verificat” la prima verificare.
export const INCERCARE_BLOCATA_MS = 15 * 60 * 1000

// 20270318a (r2, Astra 6.3 P1-01): un clip „în prelucrare” are codul primit de la Facebook (fb_video_id) și Facebook a spus explicit că îl
// prelucrează → rămâne „in_procesare” până când Facebook spune gata (publicata) sau eroare (eroare); NU trece la om și NU primește cale de
// republicare (altfel prima publicare apare mai târziu și avem dublură). Doar ritmul verificării se schimbă: în prima zi la fiecare tick,
// apoi rar (o verificare la câteva ore; o verificare fără rezultat mută updated_at). Ceasul din bază (marketing_cron_tick) și selecția din
// publica_programate folosesc ACELEAȘI praguri (testul de paritate supabase/tests/20270318a_marketing_cron_clipuri.test.js leagă valorile).
export const CLIP_VERIFICARE_DEASA_MS = 24 * 3600 * 1000   // de la începutul încercării: clipul se verifică la fiecare tick
export const CLIP_VERIFICARE_RARA_MS = 6 * 3600 * 1000     // după aceea: doar dacă ultima verificare (updated_at) e mai veche de atât
// O încercare „in_publicare” (funcția oprită la jumătate, rezultat necunoscut) e dusă la om de funcție după INCERCARE_BLOCATA_MS; ce rămâne
// peste INCERCARE_INCHIDERE_MS (funcția stricată / lot mare) închide local ceasul din bază, iar funcția nu le mai selectează (aceeași limită).
export const INCERCARE_INCHIDERE_MS = 25 * 3600 * 1000
// Clipul e „vechi” (verificare rară)? Data de început lipsă / de necitit = DA (L18: necunoscut nu înseamnă „proaspăt”). Același prag îl
// folosește ecranul (mesajul „de peste o zi”) și selecția din publica_programate.
export function clipVechi(inceputLa: unknown, acumMs: number): boolean {
  const t = typeof inceputLa === 'string' ? Date.parse(inceputLa) : NaN
  return !Number.isFinite(t) || !Number.isFinite(acumMs) || acumMs - t > CLIP_VERIFICARE_DEASA_MS
}

// Cautarea candidatilor (raspuns neclar): cel mult atatea pagini de cate 50; peste = cautare semnalata incompleta
export const CANDIDATI_PAGINI_MAX = 20
