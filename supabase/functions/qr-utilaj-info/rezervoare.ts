// Rezervorul QR al fiecărui șantier, pentru butonul „Rezervor șantier” din pagina QR (07.12.2026, decizia owner-ului).
// Sursa: RPC-ul fn_qr_rezervoare_santier(NULL) — ACEEAȘI definiție pe care o folosește alimentarea (fn_qr_alimentare_oscar), L19.
// Aici doar se numără pe șantier; regula „exact unul” e aceeași ca în RPC (zero = fără buton, două sau mai multe = refuz clar).
// Lista picată ≠ „niciun rezervor” (L18): stare „necunoscut”, iar pagina spune că nu s-a putut verifica.

export type StareRezervor =
  | { stare: "unul"; id: number; nume: string }
  | { stare: "niciunul" }
  | { stare: "mai_multe"; numar: number }
  | { stare: "necunoscut" };

export type RandRezervor = { rezervor_id: number; site_id: number; nume: string };

/** Starea rezervorului pentru fiecare șantier (cheia = id-ul șantierului). eroare = lista nu s-a putut citi. */
// Plafonul de rânduri al serverului (PostgREST max-rows = 1000): o listă care îl atinge poate fi trunchiată → nu se poate dovedi completă (L23).
export const PLAFON_RANDURI = 1000;

export function rezervorPeSantier(siteIds: number[], randuri: unknown, eroare: boolean): Map<number, StareRezervor> {
  const out = new Map<number, StareRezervor>();
  const valid = !eroare && Array.isArray(randuri) && randuri.length < PLAFON_RANDURI && randuri.every((r) =>
    r && Number.isInteger((r as RandRezervor).rezervor_id) && Number.isInteger((r as RandRezervor).site_id) && typeof (r as RandRezervor).nume === "string");
  for (const id of siteIds) {
    if (!valid) { out.set(id, { stare: "necunoscut" }); continue; }
    const ale = (randuri as RandRezervor[]).filter((r) => r.site_id === id);
    if (ale.length === 0) out.set(id, { stare: "niciunul" });
    else if (ale.length === 1) out.set(id, { stare: "unul", id: ale[0].rezervor_id, nume: ale[0].nume });
    else out.set(id, { stare: "mai_multe", numar: ale.length });
  }
  return out;
}
