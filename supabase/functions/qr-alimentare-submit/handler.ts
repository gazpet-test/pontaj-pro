// QR Alimentare Submit - publică (verify_jwt=false) — logica (index.ts = doar entrypoint-ul).
// 07.12.2026 v11 (decizia owner-ului, „Rezervor șantier”): sursa „oscar” = rezervorul ACTIV legat de ȘANTIERUL ales (logistica_rezervoare.site_id),
//                prin RPC-ul fn_qr_alimentare_oscar (migrarea 20270210a): cheia cererii (qr_cerere_id, idempotență), lock pe rezervor, stocul verificat
//                sub lock, ziua din România. Nu mai alege „rezervorul cu stocul cel mai mare”; șantier fără rezervor / cu mai multe = refuz clar.
//                Poza contorului pompei (opțională) se urcă pe o cale derivată din cheie (retrimiterea nu face fișier nou).
//                Rompetrol / Alte stații / bonul comun / PIN-ul / jurnalul de trimiteri: neschimbate.
// 02.07.2026 v10: protecție ore↔km — kilometraj introdus greșit în câmpul ore (vehicule cu plăcuță)
//                se mută automat în km; valori peste plafonul BD nu mai pică pe constraint.
// 07.06.2026 v9: prag auto-inchidere bon comun 0.5L → 5L
// 07.06.2026 v8: + site_id la INSERT bon comun
// 28.05.2026 v6: + ore/km bord | v5: + site_id alimentare | v4: BON COMUN

import { createClient } from "jsr:@supabase/supabase-js@2";

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

// Prag auto-inchidere bon comun dupa ultima alimentare
const PRAG_INCHIDERE_BON_LITRI = 5;
// Plafoane din constraint-ul BD check_ore_km_sanity (logistica_alimentari)
const MAX_ORE_BD = 100000;
const MAX_KM_BD = 2000000;
// cheia cererii: UUID canonic (litere mici sau mari), generat de pagină o dată pe intenție
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deps: clientul service_role (în teste: o bază falsă)
// deno-lint-ignore no-explicit-any
export type Deps = { supabase: any };
let clientReal: unknown = null;
export function depsReale(): Deps {
  if (!clientReal) clientReal = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  return { supabase: clientReal };
}

const json = (corp: unknown, status: number) =>
  new Response(JSON.stringify(corp), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });

// Răspunsurile RPC-ului fn_qr_alimentare_oscar care nu scriu nimic → mesaj pentru șofer + cod HTTP (4xx = sigur nescris)
export function mesajRefuzOscar(r: { cod?: string; rezervor?: string; stoc?: number | string; numar?: number }): { status: number; mesaj: string } {
  switch (r?.cod) {
    case "FARA_REZERVOR": return { status: 409, mesaj: "Șantierul ales nu are rezervor Gazpet legat. Alege altă sursă sau contactează biroul." };
    case "MAI_MULTE_REZERVOARE": return { status: 409, mesaj: `Șantierul ales are ${r.numar ?? "mai multe"} rezervoare active — biroul trebuie să lase unul singur. Contactează biroul.` };
    case "REZERVOR_SCHIMBAT": return { status: 409, mesaj: "Rezervorul șantierului tocmai s-a schimbat. Apasă din nou «Trimite»." };
    case "STOC_INSUFICIENT": return { status: 409, mesaj: `Stoc insuficient în ${r.rezervor ?? "rezervor"} (${r.stoc ?? 0} L) — contactează biroul.` };
    case "SANTIER_INVALID": return { status: 400, mesaj: "Șantier invalid. Alege din nou șantierul." };
    case "SANTIER_INACTIV": return { status: 400, mesaj: "Șantierul ales e închis. Alege alt șantier sau contactează biroul." };
    case "CANTITATE_INVALIDA": return { status: 400, mesaj: "Cantitate invalidă (0.1-2000 L, cel mult 2 zecimale)" };
    case "CITIRE_BORD_LIPSA": return { status: 400, mesaj: "Scrie orele sau km de la bord." };
    case "CITIRE_BORD_INVALIDA": return { status: 400, mesaj: "Orele / km de la bord nu sunt valide." };
    case "CERERE_ALTA": return { status: 409, mesaj: "Trimiterea aceasta a fost deja înregistrată cu alte date. Întreabă biroul înainte să mai trimiți." };
    case "CERERE_LIPSA": case "DATE_LIPSA": return { status: 400, mesaj: "Pagina e veche — reîncarcă pagina și trimite din nou." };
    default: return { status: 500, mesaj: "Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează." };
  }
}

// deno-lint-ignore no-explicit-any
async function checkRateLimit(supabase: any, active_id: number, pin: string): Promise<{ ok: boolean, count: number }> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from("logistica_qr_submit_log")
    .select("id", { count: "exact", head: true })
    .eq("active_id", active_id).eq("pin_provided", pin)
    .eq("rezultat", "success").gte("created_at", since);
  return { ok: (count || 0) < 5, count: count || 0 };
}

// deno-lint-ignore no-explicit-any
async function logAudit(supabase: any, data: any) {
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

// deno-lint-ignore no-explicit-any
async function uploadFoto(supabase: any, active_id: number, foto_base64: string, suffix: string): Promise<string | null> {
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

// Poza contorului pompei la „rezervor”: calea e derivată din cheia cererii, deci retrimiterea aceleiași intenții nu face alt fișier.
// Fișierul existent pe aceeași cale (urcat la încercarea anterioară a aceleiași chei) = același fișier. { cale } sau { eroare }.
// deno-lint-ignore no-explicit-any
export async function uploadFotoPompaOscar(supabase: any, active_id: number, cerere: string, foto_base64: string): Promise<{ cale?: string; eroare?: string }> {
  let binary: Uint8Array;
  try {
    const base64Clean = foto_base64.replace(/^data:image\/\w+;base64,/, "");
    binary = Uint8Array.from(atob(base64Clean), c => c.charCodeAt(0));
  } catch (_) { return { eroare: "poza_invalida" }; }
  if (binary.length === 0 || binary.length > 5 * 1024 * 1024) return { eroare: "poza_invalida" };
  const ext = foto_base64.startsWith("data:image/png") ? "png" : "jpg";
  const cale = `${active_id}/oscar_${cerere.toLowerCase()}_pompa.${ext}`;
  try {
    const { error } = await supabase.storage.from("qr-bonuri").upload(cale, binary, {
      contentType: ext === "png" ? "image/png" : "image/jpeg", upsert: false,
    });
    if (!error) return { cale };
    const exista = String(error.statusCode ?? "") === "409" || /already exists|duplicate/i.test(String(error.message ?? ""));
    return exista ? { cale } : { eroare: "upload" };
  } catch (_) { return { eroare: "upload" }; }
}

// deno-lint-ignore no-explicit-any
async function genCodBon(supabase: any): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const cod = String(Math.floor(1000 + Math.random() * 9000));
    const { data } = await supabase.from("logistica_bonuri_comune")
      .select("id").eq("cod_bon", cod).eq("status", "deschis").maybeSingle();
    if (!data) return cod;
  }
  return String(Date.now()).slice(-4);
}

export async function handler(req: Request, faDeps: () => Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...CORS_HEADERS, "Content-Type": "application/json" }
    });
  }
  const { supabase } = faDeps();

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const ua = req.headers.get("user-agent") || null;

  // deno-lint-ignore no-explicit-any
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
  const qr_cerere_id  = body.qr_cerere_id;

  const mode = bon_mode;
  const siteIdVal = (site_id && Number.isInteger(site_id)) ? site_id : null;
  let oreVal = (ore_la_alimentare != null && Number(ore_la_alimentare) > 0 && Number(ore_la_alimentare) < 1000000) ? Math.round(Number(ore_la_alimentare)) : null;
  let kmVal  = (km_la_alimentare  != null && Number(km_la_alimentare)  > 0 && Number(km_la_alimentare)  < 10000000) ? Math.round(Number(km_la_alimentare)) : null;
  const { pin, cantitate_litri } = body;

  if (!active_id || !Number.isInteger(active_id)) {
    await logAudit(supabase, { ip, ua, rezultat: "utilaj_invalid", error_msg: "active_id missing" });
    return new Response(JSON.stringify({ error: "Utilaj invalid" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (!pin || typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) {
    await logAudit(supabase, { active_id, pin, ip, ua, rezultat: "pin_invalid", error_msg: "format invalid" });
    return new Response(JSON.stringify({ error: "PIN invalid (4-6 cifre)" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  const cantitate = Number(cantitate_litri);
  if (!cantitate || cantitate <= 0 || cantitate > 2000) {
    await logAudit(supabase, { active_id, pin, ip, ua, rezultat: "cantitate_invalida", error_msg: `${cantitate}` });
    return new Response(JSON.stringify({ error: "Cantitate invalidă (0.1-2000 L)" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (!qr_sursa || !['oscar', 'rompetrol', 'benzinarie'].includes(qr_sursa)) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, rezultat: "error", error_msg: "qr_sursa invalid" });
    return new Response(JSON.stringify({ error: "Sursa carburant invalidă" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (mode !== "individual" && qr_sursa === "oscar") {
    return new Response(JSON.stringify({ error: "Bon comun doar pentru Rompetrol/Alte Stații, nu Oscar" }), { status: 400, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  // „Rezervor șantier” (v11): cheia cererii și șantierul sunt obligatorii (pagina veche nu le trimite → reîncărcare, nimic scris)
  if (qr_sursa === "oscar" && (typeof qr_cerere_id !== "string" || !RE_UUID.test(qr_cerere_id) || siteIdVal == null)) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "oscar: cerere / santier lipsa" });
    return json({ error: "Pagina e veche — reîncarcă pagina și trimite din nou." }, 400);
  }

  const { data: utilaj, error: utilajErr } = await supabase
    .from("logistica_active")
    .select("id, marca, model, nr_inmatriculare, cod_intern, deep_sleep, vandut, non_motor")
    .eq("id", active_id).maybeSingle();
  if (utilajErr || !utilaj) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "not found" });
    return new Response(JSON.stringify({ error: "Utilaj inexistent" }), { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  if (utilaj.vandut || utilaj.deep_sleep || utilaj.non_motor) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "inactiv" });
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
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "pin_invalid", error_msg: "no match" });
    return new Response(JSON.stringify({ error: "PIN invalid sau inactiv" }), { status: 401, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  const rl = await checkRateLimit(supabase, active_id, pin);
  if (!rl.ok) {
    await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "rate_limited", error_msg: `${rl.count}/5` });
    return new Response(JSON.stringify({ error: "Prea multe submituri. Așteaptă 60 min sau contactează biroul." }), { status: 429, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // ── „Rezervor șantier” (v11): un singur RPC face alegerea rezervorului, stocul și scrierea (nimic scris aici) ──
  if (qr_sursa === "oscar") {
    let fotoPompa: string | null = null;
    if (foto_pompa_base64) {
      const u = await uploadFotoPompaOscar(supabase, active_id, qr_cerere_id, String(foto_pompa_base64));
      if (u.eroare) {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar: poza pompei ${u.eroare}` });
        return u.eroare === "poza_invalida"
          ? json({ error: "Poza pompei nu poate fi citită. Fă din nou poza sau trimite fără ea." }, 400)
          : json({ error: "Poza pompei nu s-a putut urca. Apasă din nou «Trimite» — nu se dublează." }, 503);
      }
      fotoPompa = u.cale ?? null;
    }
    const { data: r, error: rErr } = await supabase.rpc("fn_qr_alimentare_oscar", {
      p_cerere: qr_cerere_id, p_active_id: active_id, p_site_id: siteIdVal, p_cantitate: cantitate, p_sofer_id: sofer.employee_id,
      p_ore: oreVal, p_km: kmVal, p_geo_lat: geo_lat ?? null, p_geo_lng: geo_lng ?? null, p_foto_pompa: fotoPompa, p_user_agent: ua,
      p_observatii: `[QR] Șofer: ${sofer.nume}`,
    });
    if (rErr) {
      // funcția lipsește (migrarea neaplicată) = sigur nescris; orice altă eroare (rețea, 5xx, timeout) = NECUNOSCUT: aceeași cheie la retrimitere
      const lipsa = rErr.code === "PGRST202" || rErr.code === "42883";
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar rpc ${rErr.code ?? ""}`.trim() });
      return lipsa
        ? json({ error: "Alimentarea din rezervor nu e disponibilă încă — alege altă sursă sau contactează biroul." }, 503)
        : json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 500);
    }
    if (!r || r.ok !== true) {
      const m = mesajRefuzOscar(r || {});
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar: ${r?.cod ?? "raspuns invalid"}` });
      return m.status >= 500 ? json({ error: m.mesaj, necunoscut: true }, m.status) : json({ error: m.mesaj, cod: r?.cod ?? null }, m.status);
    }
    await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, cantitate, qr_sursa, rezultat: "success", alimentare_id: r.alimentare_id, ip, ua,
      geo_lat: geo_lat ?? null, geo_lng: geo_lng ?? null, error_msg: r.deja ? "deja inregistrata (aceeasi cerere)" : null });
    return json({
      success: true,
      alimentare_id: r.alimentare_id,
      sofer_nume: sofer.nume,
      utilaj: `${utilaj.marca} ${utilaj.model} (${utilaj.nr_inmatriculare || utilaj.cod_intern})`,
      cantitate_litri: cantitate,
      sursa: qr_sursa,
      status: "matched_oscar",
      deja: r.deja === true,
      statie: r.statie ?? null,
      bon_comun_cod: null,
      bon_mode: mode,
      message: r.deja === true
        ? `✅ Alimentarea era deja înregistrată (nu s-a dublat): ${cantitate}L din ${r.statie}.`
        : `✅ Alimentare ${cantitate}L din ${r.statie}. Mulțumim, ${sofer.nume}!`,
    }, 200);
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
    if (foto_base64) fbon = await uploadFoto(supabase, active_id, foto_base64, "bon");
    if (foto_pompa_base64) fpompa = await uploadFoto(supabase, active_id, foto_pompa_base64, "pompa");
    codBonNou = await genCodBon(supabase);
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
  if (mode === "individual") {
    if (foto_base64) fotoPath = await uploadFoto(supabase, active_id, foto_base64, "bon");
    if (foto_pompa_base64) fotoPompaPath = await uploadFoto(supabase, active_id, foto_pompa_base64, "pompa");
  }

  const today = new Date().toISOString().slice(0, 10);
  // deno-lint-ignore no-explicit-any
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

  if (qr_sursa === "rompetrol") {
    insertData.statie_combustibil = bonComunId ? `Rompetrol (bon comun)` : "Rompetrol (pending QR match)";
    insertData.qr_status = "pending_match";
  } else if (qr_sursa === "benzinarie") {
    insertData.statie_combustibil = bonComunId ? `Alte Stații (bon comun)` : "Alte Stații (pending review birou)";
    insertData.qr_status = "review_birou";
  }

  const { data: alim, error: alimErr } = await supabase
    .from("logistica_alimentari").insert(insertData).select("id").single();
  if (alimErr || !alim) {
    await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: alimErr?.message || "insert failed" });
    return new Response(JSON.stringify({ error: "Eroare salvare. Încearcă din nou." }), { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // Auto-închidere bon comun dacă rămân <= 5L după alimentare
  if (bonComunId) {
    const { data: bonStatus } = await supabase.from("v_bonuri_comune_status").select("litri_ramasi").eq("id", bonComunId).maybeSingle();
    if (bonStatus && Number(bonStatus.litri_ramasi) <= PRAG_INCHIDERE_BON_LITRI) {
      await supabase.from("logistica_bonuri_comune").update({ status: "inchis", inchis_la: new Date().toISOString() }).eq("id", bonComunId);
    }
  }

  await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, cantitate, qr_sursa, rezultat: "success", alimentare_id: alim.id, ip, ua, geo_lat: geo_lat ?? null, geo_lng: geo_lng ?? null });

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
    message: mode === "creeaza_bon"
      ? `✅ Bon comun creat! COD: ${codBonNou}. Alimentare ${cantitate}L înregistrată.${bonRamasMsg}`
      : mode === "leaga_bon"
        ? `✅ Alimentare ${cantitate}L adăugată la bon comun.${bonRamasMsg}`
        : qr_sursa === "rompetrol"
          ? `✅ Alimentare ${cantitate}L Rompetrol (CARD GAZPET) înregistrată.`
          : `✅ Alimentare ${cantitate}L înregistrată. Birou verifică.`
  }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}
