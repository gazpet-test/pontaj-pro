// QR Bon Comun Lookup - publică (verify_jwt=false)
// 09.12.2026 v3 (F05, audit edge): răspuns MINIM — lista pe șantier nu mai conține codurile bonurilor și nici numele celui care l-a creat
//                (pagina leagă alimentarea prin id-ul bonului, iar codul se introduce doar manual, de cine îl are); căutarea după cod
//                întoarce doar ce afișează pagina, fără creator; „azi” = ziua din România (nu UTC). Eroarea de citire = 500, nu listă goală.
// 07.06.2026 v2: + query by site_id (bonuri active azi pe santier, fara cod)
// 28.05.2026 v1: verificare cod bon

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (corp: unknown, status: number) =>
  new Response(JSON.stringify(corp), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });

// ziua calendaristică din România (AAAA-LL-ZZ), indiferent de ora serverului (L17)
export const aziRomania = (acum = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Bucharest" }).format(acum);

// câmpurile publice ale unui bon: doar ce folosește pagina; FĂRĂ cod (în listă) și FĂRĂ creator
// deno-lint-ignore no-explicit-any
const bonPublic = (bon: any) => ({
  id: bon.id,
  qr_sursa: bon.qr_sursa,
  total_litri: Number(bon.total_litri_bon),
  litri_distribuiti: Number(bon.litri_distribuiti),
  litri_ramasi: Number(bon.litri_ramasi),
  nr_utilaje: bon.nr_utilaje,
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const url = new URL(req.url);
  const cod = url.searchParams.get("cod");
  const siteIdParam = url.searchParams.get("site_id");

  // ─── MODE 1: Query by site_id — bonurile deschise azi pe șantier, fără coduri ───
  if (siteIdParam) {
    if (!/^\d{1,9}$/.test(siteIdParam)) return json({ error: "site_id invalid" }, 400);
    const siteId = Number(siteIdParam);

    const { data: bonuri, error } = await supabase
      .from("v_bonuri_comune_status")
      // select("*") ca în v2: definiția vederii nu e în repo (coloanele nu se ghicesc); răspunsul e proiectat în bonPublic
      .select("*")
      .eq("status", "deschis")
      .eq("data_bon", aziRomania())
      .eq("site_id", siteId)
      .order("creat_la", { ascending: false });
    if (error) return json({ error: "Bonurile nu au putut fi citite. Încearcă din nou." }, 500);

    return json({ success: true, bonuri: (bonuri || []).map(bonPublic) }, 200);
  }

  // ─── MODE 2: Query by cod — cine are codul îl verifică; codul se întoarce doar pentru că l-a trimis el ───
  if (!cod || !/^\d{3,6}$/.test(cod)) return json({ error: "Parametru lipsă: cod sau site_id" }, 400);

  const { data: bon, error } = await supabase
    .from("v_bonuri_comune_status")
    .select("*")
    .eq("cod_bon", cod)
    .eq("status", "deschis")
    .maybeSingle();
  if (error) return json({ error: "Bonul nu a putut fi verificat. Încearcă din nou." }, 500);
  if (!bon) return json({ error: "Bon inexistent sau închis. Verifică codul." }, 404);

  return json({ success: true, bon: { ...bonPublic(bon), cod_bon: bon.cod_bon } }, 200);
});
