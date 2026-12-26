// Drepturile pe acțiunile din meta-publish (F01, auditul edge 09.12.2026). Aceleași reguli ca ecranul Marketing (src/Marketing.jsx)
// și ca baza (funcțiile fn_marketing_poate_* din migrarea 20270315a):
//   - vede (status, analiza)                = owner sau intrare EXPLICITĂ pe modulul 'marketing' (orice nivel);
//   - editează (genereaza)                  = owner sau nivel editor / admin pe 'marketing';
//   - aprobă / publică (publica, verifica)  = (owner sau marketing_aprobatori) ȘI drept de editare;
//   - publica_programate                    = cron (antetul x-marketing-secret) sau owner.
// Secretul cron autorizează DOAR publicarea programată (nu generare, nu publicare manuală, nu analiză).
// Decizia se ia ÎNAINTEA oricărei ramuri (inclusiv citirea tokenului Meta) — fail closed.
export type Drepturi = { cron: boolean; owner: boolean; nivel: string | null; aprobator: boolean }
export type Verdict = { ok: true } | { ok: false; status: 403; error: string }

export const ACTIUNI = ['status', 'analiza', 'genereaza', 'publica', 'verifica', 'publica_programate'] as const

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
  if (actiune === 'verifica') return poateAproba(d) ? { ok: true } : refuz('doar aprobatorii pot verifica publicarea')
  // acțiune necunoscută: răspunsul 400 vine din handler, dar tot după poartă
  return { ok: true }
}

// Stările în care textul se poate (re)genera: ciornă sau eroare (ca butonul „Rescrie cu AI”). O postare aprobată
// trebuie întâi trimisă înapoi în ciornă de un om; generarea nu schimbă textul unei postări aprobate / programate / publicate.
export const STARI_EDITABILE = ['ciorna', 'eroare'] as const
export const editabila = (status: unknown) => (STARI_EDITABILE as readonly string[]).includes(String(status))

// Publicarea o singură dată (20270315a): după ce cererea a plecat spre Facebook, doar un răspuns CLAR de refuz (HTTP 4xx cu obiect
// de eroare) dovedește că nu s-a publicat nimic. Fără răspuns în timp, eroare de rețea, 5xx sau răspuns de necitit = NECUNOSCUT:
// postarea trece în „de_verificat” și NU se retrimite orbește (omul verifică pagina).
export function raspunsSigurRefuzat(httpStatus: number, areObiectEroare: boolean): boolean {
  return httpStatus >= 400 && httpStatus < 500 && areObiectEroare
}
// O încercare rămasă „in_publicare” mai mult de atât (funcția oprită la jumătate) trece în „de_verificat” la prima verificare.
export const INCERCARE_BLOCATA_MS = 15 * 60 * 1000
