// Limita pe PIN-uri greșite pentru paginile QR publice (verify_jwt=false), 09.12.2026 (audit edge F04 / F05).
// O SINGURĂ definiție, folosită de qr-alimentare-submit (trimiterea) și de qr-bon-comun-lookup (bonurile comune) → bugetul de încercări
// greșite e COMUN (nu se ocolește schimbând funcția).
//
// Sursa = jurnalul de trimiteri logistica_qr_submit_log: un rând rezultat='pin_invalid' + error_msg='no match' = o încercare numărată.
// Fluxul (F05 r2, review jak: nicio cale care confirmă / infirmă PIN-ul fără ca încercarea să fie numărată):
//   1. limitaEsecuriPin — numără încercările din fereastră (pe utilaj și pe IP), ÎNAINTEA PIN-ului; eroare = refuz distinct;
//   2. rezervaIncercarePin — scrie rândul NUMĂRAT ÎNAINTEA verificării PIN-ului; dacă scrierea pică, PIN-ul NU se verifică (503):
//      răspunsul nu poate depinde de PIN fără ca încercarea să fi fost deja numărată;
//   3. după verificare: PIN bun → elibereazaRezervarePin(id, 'ok'); verificarea a căzut (eroare RPC) → (id, 'indisponibil');
//      PIN greșit → rândul rămâne numărat (nimic de scris). Eliberarea = UPDATE pe error_msg cu CAS (doar din 'no match');
//      dacă pică, rândul rămâne numărat (conservator: cel mult blochează mai devreme, nu permite încercări în plus).
// Limită best-effort (numărare + jurnal, nu contor atomic): contorul atomic cere un RPC nou (propus separat, necesită aprobare).
// Jurnalul NU primește PIN-ul (pin_provided = NULL).

export const FEREASTRA_PIN_MIN = 15;
export const MAX_ESECURI_PIN_IP = 10;
export const MAX_ESECURI_PIN_UTILAJ = 10;
export const MSG_NUMARAT = "no match";                 // rândul numărat (încercare greșită sau rezervare încă deschisă)
export const MSG_ELIBERAT_OK = "pin ok (rezervare)";   // PIN bun: rândul nu mai e o încercare greșită
export const MSG_ELIBERAT_INDISPONIBIL = "pin: verificarea a picat (rezervare)";

// o numărătoare validă = întreg finit, nenegativ (NaN / Infinity / -1 / 1.5 / null = eroare, nu „limită atinsă” și nici „0”)
export const numarValid = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;

// IP-ul clientului, ca în qr-alimentare-submit (primul din x-forwarded-for)
export const ipDin = (req: Request): string | null => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;

// { ok } = sub prag pe utilaj ȘI pe IP; { eroare } = citirea a picat / numărătoare nevalidă → apelantul refuză distinct (503), nu continuă
// deno-lint-ignore no-explicit-any
export async function limitaEsecuriPin(supabase: any, active_id: number, ip: string | null): Promise<{ ok: boolean; eroare?: boolean }> {
  const since = new Date(Date.now() - FEREASTRA_PIN_MIN * 60 * 1000).toISOString();
  const numara = (col: string, val: unknown) => supabase
    .from("logistica_qr_submit_log")
    .select("id", { count: "exact", head: true })
    .eq(col, val).eq("rezultat", "pin_invalid").eq("error_msg", MSG_NUMARAT).gte("created_at", since);
  const [pu, pi] = await Promise.all([numara("active_id", active_id), ip ? numara("ip_address", ip) : Promise.resolve({ count: 0, error: null })]);
  if (pu.error || pi.error || !numarValid(pu.count) || !numarValid(pi.count)) return { ok: false, eroare: true };
  return { ok: pu.count < MAX_ESECURI_PIN_UTILAJ && pi.count < MAX_ESECURI_PIN_IP };
}

export type DateIncercare = {
  active_id: number; ip: string | null; ua: string | null;
  qr_sursa?: string | null; cantitate?: number | null; geo_lat?: number | null; geo_lng?: number | null;
};

// Rândul numărat, scris ÎNAINTEA verificării PIN-ului. Întoarce id-ul rândului sau null dacă scrierea a picat / nu s-a confirmat
// (apelantul NU verifică PIN-ul atunci).
// deno-lint-ignore no-explicit-any
export async function rezervaIncercarePin(supabase: any, d: DateIncercare): Promise<number | null> {
  try {
    const { data, error } = await supabase.from("logistica_qr_submit_log").insert({
      active_id: d.active_id, pin_provided: null, sofer_id_match: null, cantitate_litri: d.cantitate ?? null,
      qr_sursa: d.qr_sursa ?? null, rezultat: "pin_invalid", alimentare_id: null,
      geolocation_lat: d.geo_lat ?? null, geolocation_lng: d.geo_lng ?? null, ip_address: d.ip, user_agent: d.ua,
      error_msg: MSG_NUMARAT,
    }).select("id").single();
    if (error || !data || !Number.isSafeInteger(data.id)) return null;
    return data.id;
  } catch (_) {
    return null;
  }
}

// Rezervarea nu mai e o încercare greșită: PIN bun ('ok') sau verificarea PIN-ului a căzut ('indisponibil' — o cădere nu consumă
// bugetul). CAS pe error_msg = 'no match'. Întoarce true doar dacă exact rândul rezervat s-a schimbat; altfel rămâne numărat.
// deno-lint-ignore no-explicit-any
export async function elibereazaRezervarePin(supabase: any, id: number, motiv: "ok" | "indisponibil"): Promise<boolean> {
  try {
    const { data, error } = await supabase.from("logistica_qr_submit_log")
      .update({ error_msg: motiv === "ok" ? MSG_ELIBERAT_OK : MSG_ELIBERAT_INDISPONIBIL })
      .eq("id", id).eq("rezultat", "pin_invalid").eq("error_msg", MSG_NUMARAT)
      .select("id");
    return !error && Array.isArray(data) && data.length === 1;
  } catch (_) {
    return false;
  }
}
