// QR Bon Comun Lookup - publică (verify_jwt=false)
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const url = new URL(req.url);
  const cod = url.searchParams.get("cod");
  const siteIdParam = url.searchParams.get("site_id");

  // ─── MODE 1: Query by site_id (nou) ───────────────────────────────
  if (siteIdParam) {
    const siteId = parseInt(siteIdParam);
    if (isNaN(siteId)) {
      return new Response(JSON.stringify({ error: "site_id invalid" }), {
        status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
      });
    }

    const azi = new Date().toISOString().split("T")[0]; // YYYY-MM-DD

    const { data: bonuri } = await supabase
      .from("v_bonuri_comune_status")
      .select("*")
      .eq("status", "deschis")
      .eq("data_bon", azi)
      .eq("site_id", siteId)
      .order("creat_la", { ascending: false });

    return new Response(JSON.stringify({
      success: true,
      bonuri: (bonuri || []).map(bon => ({
        id: bon.id,
        cod_bon: bon.cod_bon,
        qr_sursa: bon.qr_sursa,
        total_litri: Number(bon.total_litri_bon),
        litri_distribuiti: Number(bon.litri_distribuiti),
        litri_ramasi: Number(bon.litri_ramasi),
        nr_utilaje: bon.nr_utilaje,
        creat_de: bon.creat_de_nume,
        status_distributie: bon.status_distributie,
      }))
    }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // ─── MODE 2: Query by cod (original) ──────────────────────────────
  if (!cod || !/^\d{3,6}$/.test(cod)) {
    return new Response(JSON.stringify({ error: "Parametru lipsă: cod sau site_id" }), {
      status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  const { data: bon } = await supabase
    .from("v_bonuri_comune_status")
    .select("*")
    .eq("cod_bon", cod)
    .eq("status", "deschis")
    .maybeSingle();

  if (!bon) {
    return new Response(JSON.stringify({ error: "Bon inexistent sau închis. Verifică codul." }), {
      status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  return new Response(JSON.stringify({
    success: true,
    bon: {
      id: bon.id,
      cod_bon: bon.cod_bon,
      qr_sursa: bon.qr_sursa,
      total_litri: Number(bon.total_litri_bon),
      litri_distribuiti: Number(bon.litri_distribuiti),
      litri_ramasi: Number(bon.litri_ramasi),
      nr_utilaje: bon.nr_utilaje,
      creat_de: bon.creat_de_nume,
      status_distributie: bon.status_distributie,
    }
  }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
});
