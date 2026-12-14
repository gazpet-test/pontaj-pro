// Tronsoanele fiecărui șantier, pentru câmpul „Tronson” din pagina QR (decizia owner-ului 08.12.2026).
// Sursa: RPC-ul fn_qr_tronsoane(p_active_id) (migrarea 20270213a) = fn_tronsoane_santier (O SINGURĂ definiție, L19: proiectul șantierului are cel
// puțin 2 tronsoane) + „ultim” = ultimul tronson folosit de ACEST utilaj pe acel șantier. Aici doar se grupează pe șantier.
// Lista picată / cu formă greșită / care atinge plafonul serverului ≠ „fără tronsoane” (L18, L23): stare „necunoscut”, pagina spune asta
// și trimite fără tronson.

export type Tronson = { id: number; cod: string; denumire: string | null };
export type StareTronsoane =
  | { stare: "fara" }
  | { stare: "lista"; lista: Tronson[]; ultim: number | null }
  | { stare: "necunoscut" };

type RandTronson = { site_id: number; tronson_id: number; cod: string; denumire: string | null; ordine: number | null; ultim: boolean };

// Plafonul de rânduri al serverului (PostgREST max-rows = 1000): o listă care îl atinge poate fi trunchiată → nu se poate dovedi completă (L23).
export const PLAFON_RANDURI = 1000;

const randValid = (r: unknown): r is RandTronson => {
  const x = r as RandTronson;
  return !!x && Number.isInteger(x.site_id) && Number.isSafeInteger(x.tronson_id) && x.tronson_id > 0 && typeof x.cod === "string"
    && (x.denumire === null || typeof x.denumire === "string") && typeof x.ultim === "boolean";
};

/** Starea tronsoanelor pentru fiecare șantier (cheia = id-ul șantierului). eroare = lista nu s-a putut citi. */
export function tronsoanePeSantier(siteIds: number[], randuri: unknown, eroare: boolean): Map<number, StareTronsoane> {
  const out = new Map<number, StareTronsoane>();
  const valid = !eroare && Array.isArray(randuri) && randuri.length < PLAFON_RANDURI && randuri.every(randValid);
  // un tronson care apare de două ori pe același șantier = formă greșită (lista nu e cea din definiție) → necunoscut pe tot
  const vazute = new Set<string>();
  const unic = valid && (randuri as RandTronson[]).every((r) => { const k = `${r.site_id}|${r.tronson_id}`; if (vazute.has(k)) return false; vazute.add(k); return true; });
  // cel mult un „ultim” pe șantier
  const ultime = new Map<number, number>();
  const unUltim = unic && (randuri as RandTronson[]).every((r) => { if (!r.ultim) return true; if (ultime.has(r.site_id)) return false; ultime.set(r.site_id, r.tronson_id); return true; });
  for (const id of siteIds) {
    if (!unUltim) { out.set(id, { stare: "necunoscut" }); continue; }
    // ordinea vine din RPC (ordine, cod, id) și se păstrează
    const ale = (randuri as RandTronson[]).filter((r) => r.site_id === id);
    if (ale.length === 0) out.set(id, { stare: "fara" });
    // r2 (Jakarinos r1 P2): definiția întoarce 0 sau >= 2; UN rând = abatere de contract / listă incompletă → necunoscut, nu „fără câmp”
    else if (ale.length === 1) out.set(id, { stare: "necunoscut" });
    else out.set(id, { stare: "lista", lista: ale.map((r) => ({ id: r.tronson_id, cod: r.cod, denumire: r.denumire })), ultim: ultime.get(id) ?? null });
  }
  return out;
}
