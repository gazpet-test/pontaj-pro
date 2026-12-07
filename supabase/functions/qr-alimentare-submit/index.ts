// QR Alimentare Submit - publică (verify_jwt=false)
// 02.07.2026 v10: protecție ore↔km — kilometraj introdus greșit în câmpul ore (vehicule cu plăcuță)
//                se mută automat în km; valori peste plafonul BD nu mai pică pe constraint.
// 07.06.2026 v9: prag auto-inchidere bon comun 0.5L → 5L
// 07.06.2026 v8: + site_id la INSERT bon comun
// 28.05.2026 v6: + ore/km bord | v5: + site_id alimentare | v4: BON COMUN

import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

// Prag auto-inchidere bon comun dupa ultima alimentare
const PRAG_INCHIDERE_BON_LITRI = 5;
// Plafoane din constraint-ul BD check_ore_km_sanity (logistica_alimentari)
const MAX_ORE_BD = 100000;
const MAX_KM_BD = 2000000;

async function checkRateLimit(active_id: number, pin: string): Promise<{ ok: boolean, count: number }> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from("logistica_qr_submit_log")
    .select("id", { count: "exact", head: true })
    .eq("active_id", active_id).eq("pin_provided", pin)
    .eq("rezultat", "success").gte("created_at", since);
  return { ok: (count || 0) < 5, count: count || 0 };
}

async function logAudit(data: any) {
  try {
    await supabase.from("logistica_qr_submit_log").insert({
      active_id: data.active_id ?? null, pin_provided: data.pin ?? null,
      sofer_id_match: data.sofer_id ?? null, cantitate_litri: data.cantitate ?? null,
      qr_sursa: data.qr_sursa ?? null, rezultat: data.rezultat,
      alimentare_id: data.alimentare_id ?? null,
      geolocation_lat: data.geo_lat ?? null, geolocation_lng: data.geo_lng ?? null,
      ip_address: data.ip ?? null, user_agent: data.ua ?? null,
      error_msg: data.error_msg ?? null,
    });
  } catch (_) { }
}

async function uploadFoto(active_id: number, foto_base64: string, suffix: string): Promise<string | null> {
  try {
    const base64Clean = foto_base64.replace(/^data:image\/\w+;base64,/, "");
    const binary = Uint8Array.from(atob(base64Clean), c => c.charCodeAt(0));
    if (binary.length > 5 * 1024 * 1024) return null;
    const ext = foto_base64.includes("image/png") ? "png" : "jpg";
    const path = `${active_id}/${Date.now()}_${suffix}_${Math.random().toString(36).slice(2, 8)}.${ext}`;
    const { error } = await supabase.storage.from("qr-bonuri").upload(path, binary, {
      contentType: ext === "png" ? "image/png" : "image/jpeg", upsert: false,
    });
    if (error) return null;
    return path;
  } catch (_) { return null; }
}

async function genCodBon(): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const cod = String(Math.floor(1000 + Math.random() * 9000));
    const { data } = await supabase.from("logistica_bonuri_comune")
      .select("id").eq("cod_bon", cod).eq("status", "deschis").maybeSingle();
    if (!data) return cod;
  }
  return String(Date.now()).slice(-4);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const ua = req.headers.get("user-agent") || null;

  let body: any;
  try { body = await req.json(); }
  catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }

  const active_id = body.active_id ?? body.utilaj_id;
  const qr_sursa  = body.qr_sursa  ?? body.sursa;
  const geo_lat   = body.geo_lat   ?? body.lat;
  const geo_lng   = body.geo_lng   ?? body.lng;
  const foto_base64       = body.foto_base64       ?? body.foto_bon_base64;
  const foto_pompa_base64 = body.foto_pompa_base64;
  const bon_mode      = body.bon_mode  || "individual";
  const total_litri_bon = body.total_litri_bon;
  const bon_cod       = body.bon_cod;
  const bon_comun_id  = body.bon_comun_id;
  const site_id       = body.site_id;
  const ore_la_alimentare = body.ore_la_alimentare ?? body.ore_bord;
  const km_la_alimentare  = body.km_la_alimentare  ?? body.km_bord;

  const mode = bon_mode;
  const siteIdVal = (site_id && Number.isInteger(site_id)) ? site_id : null;
  let oreVal = (ore_la_alimentare != null && Number(ore_la_alimentare) > 0 && Number(ore_la_alimentare) < 1000000) ? Math.round(Number(ore_la_alimentare)) : null;
  let kmVal  = (km_la_alimentare  != null && Number(km_la_alimentare)  > 0 && Number(km_la_alimentare)  < 10000000) ? Math.round(Number(km_la_alimentare)) : null;
  const { pin, cantitate_litri } = body;

  if (!active_id || !Number.isInteger(active_id)) {
    await logAudit({ ip, ua, rezultat: "utilaj_invalid", error_msg: "active_id missing" });
    return new Response(JSON.stringify({ error: "Utilaj invalid" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (!pin || typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) {
    await logAudit({ active_id, pin, ip, ua, rezultat: "pin_invalid", error_msg: "format invalid" });
    return new Response(JSON.stringify({ error: "PIN invalid (4-6 cifre)" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  const cantitate = Number(cantitate_litri);
  if (!cantitate || cantitate <= 0 || cantitate > 2000) {
    await logAudit({ active_id, pin, ip, ua, rezultat: "cantitate_invalida", error_msg: `${cantitate}` });
    return new Response(JSON.stringify({ error: "Cantitate invalidă (0.1-2000 L)" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (!qr_sursa || !['oscar', 'rompetrol', 'benzinarie'].includes(qr_sursa)) {
    await logAudit({ active_id, pin, ip, ua, cantitate, rezultat: "error", error_msg: "qr_sursa invalid" });
    return new Response(JSON.stringify({ error: "Sursa carburant invalidă" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (mode !== "individual" && qr_sursa === "oscar") {
    return new Response(JSON.stringify({ error: "Bon comun doar pentru Rompetrol/Alte Stații, nu Oscar" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  const { data: utilaj, error: utilajErr } = await supabase
    .from("logistica_active")
    .select("id, marca, model, nr_inmatriculare, cod_intern, deep_sleep, vandut, non_motor")
    .eq("id", active_id).maybeSingle();
  if (utilajErr || !utilaj) {
    await logAudit({ active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "not found" });
    return new Response(JSON.stringify({ error: "Utilaj inexistent" }), { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (utilaj.vandut || utilaj.deep_sleep || utilaj.non_motor) {
    await logAudit({ active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "inactiv" });
    return new Response(JSON.stringify({ error: "Utilajul nu mai e activ - contactează biroul" }), { status: 403, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // ── Protecție ore↔km (02.07.2026) ─────────────────────────────
  // Vehiculele cu plăcuță auto se măsoară în km. Dacă valoarea din câmpul „ore"
  // depășește plafonul BD (100.000), e clar kilometraj introdus în câmpul greșit
  // (ex. vehicul setat eronat pe l/h) — o mutăm în km, ca alimentarea să nu fie
  // respinsă de constraint-ul check_ore_km_sanity.
  const arePlacuta = !!(utilaj.nr_inmatriculare && /\d/.test(utilaj.nr_inmatriculare));
  if (oreVal != null && oreVal > MAX_ORE_BD) {
    if (arePlacuta && kmVal == null && oreVal <= MAX_KM_BD) { kmVal = oreVal; }
    oreVal = null;  // ca ore, valoarea e imposibilă — nu o lăsăm să pice INSERT-ul
  }
  if (kmVal != null && kmVal > MAX_KM_BD) kmVal = null;

  const { data: soferiData } = await supabase.rpc("fn_qr_lookup_pin", { p_pin: pin });
  const sofer = Array.isArray(soferiData) && soferiData.length > 0 ? soferiData[0] : null;
  if (!sofer) {
    await logAudit({ active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "pin_invalid", error_msg: "no match" });
    return new Response(JSON.stringify({ error: "PIN invalid sau inactiv" }), { status: 401, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  const rl = await checkRateLimit(active_id, pin);
  if (!rl.ok) {
    await logAudit({ active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "rate_limited", error_msg: `${rl.count}/5` });
    return new Response(JSON.stringify({ error: "Prea multe submituri. Așteaptă 60 min sau contactează biroul." }), { status: 429, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  let bonComunId: number | null = null;
  let codBonNou: string | null = null;

  if (mode === "creeaza_bon") {
    const totalBon = Number(total_litri_bon);
    if (!totalBon || totalBon <= 0 || totalBon > 50000) {
      return new Response(JSON.stringify({ error: "Total bon invalid (0.1-50000 L)" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    if (cantitate > totalBon) {
      return new Response(JSON.stringify({ error: `Cantitatea (${cantitate}L) depășește totalul bonului (${totalBon}L)` }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    let fbon: string | null = null, fpompa: string | null = null;
    if (foto_base64) fbon = await uploadFoto(active_id, foto_base64, "bon");
    if (foto_pompa_base64) fpompa = await uploadFoto(active_id, foto_pompa_base64, "pompa");
    codBonNou = await genCodBon();
    const { data: bonNou, error: bonErr } = await supabase
      .from("logistica_bonuri_comune")
      .insert({
        cod_bon: codBonNou, qr_sursa, total_litri_bon: totalBon,
        foto_bon_path: fbon, foto_pompa_path: fpompa,
        creat_de_sofer_id: sofer.employee_id, status: "deschis",
        site_id: siteIdVal,
        observatii: `Creat prin QR de ${sofer.nume}`,
      }).select("id").single();
    if (bonErr || !bonNou) {
      return new Response(JSON.stringify({ error: "Eroare creare bon comun: " + (bonErr?.message || "") }), { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    bonComunId = bonNou.id;
  } else if (mode === "leaga_bon") {
    if (bon_comun_id && Number.isInteger(bon_comun_id)) {
      const { data: bon } = await supabase
        .from("v_bonuri_comune_status")
        .select("*").eq("id", bon_comun_id).eq("status", "deschis").maybeSingle();
      if (!bon) {
        return new Response(JSON.stringify({ error: "Bon inexistent sau închis" }), { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
      }
      const ramasi = Number(bon.litri_ramasi);
      if (cantitate > ramasi + 0.5) {
        return new Response(JSON.stringify({ error: `Bonul mai are doar ${ramasi}L disponibili (ceri ${cantitate}L)` }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
      }
      bonComunId = bon.id;
    } else if (bon_cod && /^\d{3,6}$/.test(String(bon_cod))) {
      const { data: bon } = await supabase
        .from("v_bonuri_comune_status")
        .select("*").eq("cod_bon", String(bon_cod)).eq("status", "deschis").maybeSingle();
      if (!bon) {
        return new Response(JSON.stringify({ error: "Bon inexistent sau închis. Verifică codul." }), { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
      }
      const ramasi = Number(bon.litri_ramasi);
      if (cantitate > ramasi + 0.5) {
        return new Response(JSON.stringify({ error: `Bonul ${bon_cod} mai are doar ${ramasi}L disponibili (ceri ${cantitate}L)` }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
      }
      bonComunId = bon.id;
    } else {
      return new Response(JSON.stringify({ error: "Specificați bon_comun_id sau bon_cod" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
  }

  let fotoPath: string | null = null;
  let fotoPompaPath: string | null = null;
  if (mode === "individual" && qr_sursa !== "oscar") {
    if (foto_base64) fotoPath = await uploadFoto(active_id, foto_base64, "bon");
    if (foto_pompa_base64) fotoPompaPath = await uploadFoto(active_id, foto_pompa_base64, "pompa");
  }

  const today = new Date().toISOString().slice(0, 10);
  const insertData: any = {
    active_id, data_alimentare: today, cantitate_litri: cantitate,
    qr_sofer_id: sofer.employee_id, qr_sursa, qr_submit_la: new Date().toISOString(),
    qr_geolocation_lat: geo_lat ?? null, qr_geolocation_lng: geo_lng ?? null,
    qr_foto_path: fotoPath, qr_foto_pompa_path: fotoPompaPath,
    qr_user_agent: ua, bon_comun_id: bonComunId,
    site_id: siteIdVal,
    sursa_alocare_santier: siteIdVal ? 'qr' : null,
    ore_la_alimentare: oreVal, km_la_alimentare: kmVal,
    observatii: `[QR] Șofer: ${sofer.nume}${bonComunId ? ` | bon comun` : ""}`,
  };

  if (qr_sursa === "oscar") {
    const { data: rez } = await supabase
      .from("logistica_rezervoare").select("id, nume, stoc_curent_litri")
      .eq("activ", true).eq("tip", "rezervor_propriu").gt("stoc_curent_litri", 0)
      .order("stoc_curent_litri", { ascending: false }).limit(1).maybeSingle();
    if (!rez) {
      await logAudit({ active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "no rezervor" });
      return new Response(JSON.stringify({ error: "Niciun rezervor propriu cu stoc - contactează biroul" }), { status: 503, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    if (Number(rez.stoc_curent_litri) < cantitate) {
      await logAudit({ active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "stoc insuf" });
      return new Response(JSON.stringify({ error: `Stoc insuficient în ${rez.nume} (${rez.stoc_curent_litri}L)` }), { status: 503, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }
    const { data: ult } = await supabase.from("logistica_alimentari").select("pret_per_litru")
      .eq("rezervor_id", rez.id).not("pret_per_litru", "is", null)
      .order("data_alimentare", { ascending: false }).order("created_at", { ascending: false }).limit(1).maybeSingle();
    const pretL = Number(ult?.pret_per_litru) || 10.0;
    insertData.rezervor_id = rez.id;
    insertData.statie_combustibil = `${rez.nume} (vrac propriu)`;
    insertData.pret_per_litru = pretL;
    insertData.pret_total = pretL * cantitate;
    insertData.qr_status = "matched_oscar";
  } else if (qr_sursa === "rompetrol") {
    insertData.statie_combustibil = bonComunId ? `Rompetrol (bon comun)` : "Rompetrol (pending QR match)";
    insertData.qr_status = "pending_match";
  } else if (qr_sursa === "benzinarie") {
    insertData.statie_combustibil = bonComunId ? `Alte Stații (bon comun)` : "Alte Stații (pending review birou)";
    insertData.qr_status = "review_birou";
  }

  const { data: alim, error: alimErr } = await supabase
    .from("logistica_alimentari").insert(insertData).select("id").single();
  if (alimErr || !alim) {
    await logAudit({ active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: alimErr?.message || "insert failed" });
    return new Response(JSON.stringify({ error: "Eroare salvare. Încearcă din nou." }), { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // Auto-închidere bon comun dacă rămân <= 5L după alimentare
  if (bonComunId) {
    const { data: bonStatus } = await supabase.from("v_bonuri_comune_status").select("litri_ramasi").eq("id", bonComunId).maybeSingle();
    if (bonStatus && Number(bonStatus.litri_ramasi) <= PRAG_INCHIDERE_BON_LITRI) {
      await supabase.from("logistica_bonuri_comune").update({ status: "inchis", inchis_la: new Date().toISOString() }).eq("id", bonComunId);
    }
  }

  await logAudit({ active_id, pin, sofer_id: sofer.employee_id, cantitate, qr_sursa, rezultat: "success", alimentare_id: alim.id, ip, ua, geo_lat: geo_lat ?? null, geo_lng: geo_lng ?? null });

  let bonRamasMsg = "";
  if (bonComunId) {
    const { data: bs } = await supabase.from("v_bonuri_comune_status").select("litri_ramasi, total_litri_bon, nr_utilaje").eq("id", bonComunId).maybeSingle();
    if (bs) bonRamasMsg = ` ${Number(bs.litri_ramasi)}L rămași din ${Number(bs.total_litri_bon)}L (${bs.nr_utilaje} utilaje).`;
  }

  return new Response(JSON.stringify({
    success: true,
    alimentare_id: alim.id,
    sofer_nume: sofer.nume,
    utilaj: `${utilaj.marca} ${utilaj.model} (${utilaj.nr_inmatriculare || utilaj.cod_intern})`,
    cantitate_litri: cantitate,
    sursa: qr_sursa,
    status: insertData.qr_status,
    bon_comun_cod: codBonNou || null,
    bon_mode: mode,
    message: qr_sursa === "oscar"
      ? `✅ Alimentare ${cantitate}L din ${insertData.statie_combustibil}. Mulțumim, ${sofer.nume}!`
      : mode === "creeaza_bon"
        ? `✅ Bon comun creat! COD: ${codBonNou}. Alimentare ${cantitate}L înregistrată.${bonRamasMsg}`
        : mode === "leaga_bon"
          ? `✅ Alimentare ${cantitate}L adăugată la bon comun.${bonRamasMsg}`
          : qr_sursa === "rompetrol"
            ? `✅ Alimentare ${cantitate}L Rompetrol (CARD GAZPET) înregistrată.`
            : `✅ Alimentare ${cantitate}L înregistrată. Birou verifică.`
  }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
});
