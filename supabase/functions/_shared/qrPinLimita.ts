// Limita pe PIN-uri greșite pentru paginile QR publice (verify_jwt=false), 09.12.2026 (audit edge F04 / F05).
// Sursa = jurnalul de trimiteri logistica_qr_submit_log: un rând rezultat='pin_invalid' + error_msg='no match' = un PIN real încercat
// și respins (formele invalide au alt error_msg și nu se numără). Aceleași filtre și praguri ca limita din qr-alimentare-submit (F04),
// pe același jurnal → bugetul de încercări greșite e COMUN pentru trimitere și pentru căutarea bonurilor (nu se ocolește schimbând
// funcția). Limită best-effort (citire + jurnal, nu contor atomic): contorul atomic cere un RPC nou (propus separat, necesită aprobare).
// Jurnalul NU primește PIN-ul (pin_provided = NULL).

export const FEREASTRA_PIN_MIN = 15;
export const MAX_ESECURI_PIN_IP = 10;
export const MAX_ESECURI_PIN_UTILAJ = 10;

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
    .eq(col, val).eq("rezultat", "pin_invalid").eq("error_msg", "no match").gte("created_at", since);
  const [pu, pi] = await Promise.all([numara("active_id", active_id), ip ? numara("ip_address", ip) : Promise.resolve({ count: 0, error: null })]);
  if (pu.error || pi.error || !numarValid(pu.count) || !numarValid(pi.count)) return { ok: false, eroare: true };
  return { ok: pu.count < MAX_ESECURI_PIN_UTILAJ && pi.count < MAX_ESECURI_PIN_IP };
}

// Un PIN greșit intră în jurnal (fără PIN). Întoarce false dacă scrierea a picat: apelantul NU dă răspunsul („PIN greșit”) fără ca
// încercarea să fi fost numărată (altfel căderea jurnalului ar permite încercări nelimitate).
// deno-lint-ignore no-explicit-any
export async function jurnalPinGresit(supabase: any, d: { active_id: number; ip: string | null; ua: string | null; qr_sursa?: string | null }): Promise<boolean> {
  try {
    const { error } = await supabase.from("logistica_qr_submit_log").insert({
      active_id: d.active_id, pin_provided: null, sofer_id_match: null, cantitate_litri: null,
      qr_sursa: d.qr_sursa ?? null, rezultat: "pin_invalid", alimentare_id: null,
      geolocation_lat: null, geolocation_lng: null, ip_address: d.ip, user_agent: d.ua, error_msg: "no match",
    });
    return !error;
  } catch (_) {
    return false;
  }
}
