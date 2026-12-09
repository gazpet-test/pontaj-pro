// QR Utilaj Info - publică (verify_jwt=false)
// 08.12.2026 v8: + tronsoane pe fiecare șantier (câmpul „Tronson”, decizia owner-ului): din fn_qr_tronsoane (migrarea 20270213a) — doar
//                șantierele cu >= 2 tronsoane, cu ultimul tronson folosit de utilaj; lista picată = „necunoscut”, nu „fără tronsoane”
// 07.12.2026 v7: + rezervor_qr pe fiecare șantier (butonul „Rezervor șantier”): din fn_qr_rezervoare_santier (migrarea 20270210a),
//                aceeași definiție ca la alimentare; lista picată = „necunoscut”, nu „niciun rezervor”
// 07.06.2026 v6: + denumire_qr pe santiere (afisaj scurt in QR)
// 28.05.2026 v4: + unitate_norma | v3: + lista santiere | v2: + documente + scadente

import { createClient } from "jsr:@supabase/supabase-js@2";
import { rezervorPeSantier } from "./rezervoare.ts";
import { tronsoanePeSantier } from "./tronsoane.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function zileRamase(dataExp: string | null): number | null {
  if (!dataExp) return null;
  const exp = new Date(dataExp + "T00:00:00");
  const azi = new Date();
  azi.setHours(0, 0, 0, 0);
  return Math.round((exp.getTime() - azi.getTime()) / (24 * 3600 * 1000));
}

function statusDoc(zile: number | null): string {
  if (zile === null) return "fara_data";
  if (zile < 0) return "expirat";
  if (zile <= 30) return "expira_curand";
  return "valid";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });

  const url = new URL(req.url);
  const id = url.searchParams.get("id");

  if (!id || !/^\d+$/.test(id)) {
    return new Response(JSON.stringify({ error: "ID utilaj invalid" }), {
      status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }
  const aid = parseInt(id);

  const { data: utilaj, error } = await supabase
    .from("logistica_active")
    .select("id, cod_intern, marca, model, nr_inmatriculare, tip_carburant, an_fabricatie, deep_sleep, vandut, non_motor, site_id, km_actuali, ore_functionare_actuale, interval_service_km, interval_service_ore, unitate_norma, sites(name)")
    .eq("id", aid)
    .maybeSingle();

  if (error || !utilaj) {
    return new Response(JSON.stringify({ error: "Utilaj inexistent" }), {
      status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  if (utilaj.vandut || utilaj.deep_sleep || utilaj.non_motor) {
    return new Response(JSON.stringify({
      error: utilaj.vandut ? "Utilaj vândut - contactează biroul" :
             utilaj.deep_sleep ? "Utilaj scos din uz - contactează biroul" :
             "Utilaj fără motor - nu se aplică alimentări"
    }), { status: 403, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // DOCUMENTE
  const { data: docs } = await supabase
    .from("logistica_documente")
    .select("data_expirare, tip_id, logistica_tipuri_documente(nume)")
    .or(`active_id.eq.${aid},and(entitate_id.eq.${aid},entitate_tip.eq.activ)`)
    .not("data_expirare", "is", null);

  const docMap = new Map<string, { nume: string, data_expirare: string, zile: number | null, status: string }>();
  for (const d of (docs || [])) {
    const nume = (d as any).logistica_tipuri_documente?.nume || "Document";
    const zile = zileRamase(d.data_expirare);
    const existing = docMap.get(nume);
    if (!existing || (existing.zile !== null && zile !== null && zile > existing.zile)) {
      docMap.set(nume, { nume, data_expirare: d.data_expirare, zile, status: statusDoc(zile) });
    }
  }
  const documente = [...docMap.values()].sort((a, b) => {
    const order: Record<string, number> = { expirat: 0, expira_curand: 1, valid: 2, fara_data: 3 };
    return (order[a.status] ?? 9) - (order[b.status] ?? 9);
  });

  // SCADENTA SERVICE
  let service: any = null;
  const { data: alertaService } = await supabase
    .from("v_logistica_alerte_globale")
    .select("tip, km_ramase, nivel, mesaj")
    .eq("asset_id", aid)
    .in("tip", ["revizie_km", "revizie_ore", "revizie_data"])
    .order("nivel", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (alertaService) {
    service = { mesaj: alertaService.mesaj, km_ramase: alertaService.km_ramase, nivel: alertaService.nivel };
  } else if (utilaj.interval_service_km && utilaj.km_actuali != null) {
    const kmInThisCycle = utilaj.km_actuali % utilaj.interval_service_km;
    const kmRamase = utilaj.interval_service_km - kmInThisCycle;
    service = {
      mesaj: `Următorul service în ~${kmRamase.toLocaleString("ro-RO")} km`,
      km_ramase: kmRamase,
      nivel: kmRamase < 500 ? "urgent" : "ok",
    };
  }

  // Ultimele 3 alimentari
  const { data: ultime } = await supabase
    .from("logistica_alimentari")
    .select("data_alimentare, cantitate_litri, statie_combustibil")
    .eq("active_id", aid)
    .order("data_alimentare", { ascending: false })
    .limit(3);

  // SANTIERE active — cu denumire_qr pentru afisaj scurt in QR
  const { data: sitesData } = await supabase
    .from("sites")
    .select("id, name, denumire_qr, active")
    .order("name");
  // Rezervorul QR al fiecărui șantier (o singură definiție, în BD); eroarea nu devine „niciun rezervor”
  const { data: rezData, error: rezErr } = await supabase.rpc("fn_qr_rezervoare_santier", { p_site_id: null });
  const santiereActive = (sitesData || []).filter((s: any) => s.active !== false);
  const rezPeSantier = rezervorPeSantier(santiereActive.map((s: any) => s.id), rezData, !!rezErr);
  // Tronsoanele fiecărui șantier + ultimul tronson al utilajului (o singură definiție, în BD); eroarea nu devine „fără tronsoane”
  const { data: trData, error: trErr } = await supabase.rpc("fn_qr_tronsoane", { p_active_id: aid });
  const trPeSantier = tronsoanePeSantier(santiereActive.map((s: any) => s.id), trData, !!trErr);
  const santiere = santiereActive
    .map((s: any) => ({
      id: s.id,
      name: s.name,
      denumire_qr: s.denumire_qr || s.name,  // fallback la name daca lipseste
      rezervor_qr: rezPeSantier.get(s.id) ?? { stare: "necunoscut" },
      tronsoane: trPeSantier.get(s.id) ?? { stare: "necunoscut" },
    }));

  // Decide metrica: ore vs km
  const un = (utilaj.unitate_norma || "").toLowerCase();
  let metric_tip = "none";
  if (un.includes("/h")) metric_tip = "ore";
  else if (un.includes("km")) metric_tip = "km";

  return new Response(JSON.stringify({
    success: true,
    utilaj: {
      id: utilaj.id,
      cod_intern: utilaj.cod_intern,
      marca: utilaj.marca,
      model: utilaj.model,
      nr_inmatriculare: utilaj.nr_inmatriculare,
      tip_carburant: utilaj.tip_carburant,
      an_fabricatie: utilaj.an_fabricatie,
      santier: (utilaj as any).sites?.name || null,
      site_id: utilaj.site_id || null,
      km_actuali: utilaj.km_actuali,
      ore_functionare: utilaj.ore_functionare_actuale,
      unitate_norma: utilaj.unitate_norma || null,
      metric_tip,
    },
    santiere,
    documente,
    service,
    ultime_alimentari: (ultime || []).map(a => ({
      data: a.data_alimentare,
      litri: a.cantitate_litri,
      statie: a.statie_combustibil,
    })),
  }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
});
