// QR Alimentare Submit - publică (verify_jwt=false) — logica (index.ts = doar entrypoint-ul).
// 07.12.2026 v11 (decizia owner-ului, „Rezervor șantier”): sursa „oscar” = rezervorul ACTIV legat de ȘANTIERUL ales (logistica_rezervoare.site_id),
//                prin RPC-ul fn_qr_alimentare_oscar (migrarea 20270210a): cheia cererii (qr_cerere_id, idempotență), lock pe rezervor, stocul verificat
//                sub lock, ziua din România. Nu mai alege „rezervorul cu stocul cel mai mare”; șantier fără rezervor / cu mai multe = refuz clar.
//                Poza contorului pompei (opțională) se urcă pe o cale derivată din cheie + sha256 al conținutului (retrimiterea nu face fișier nou;
//                altă poză cu aceeași cheie = CERERE_ALTA). r2: cererea deja salvată se reconciliază și peste limita pe oră, fără urcare;
//                pagina veche (fără cheie) primește o cheie de la server, ca alimentarea să meargă ca înainte cât se publică pagina nouă.
//                Rompetrol / Alte stații / bonul comun / PIN-ul / jurnalul de trimiteri: neschimbate.
// 08.12.2026 v12 (decizia owner-ului): TRONSONUL la alimentare, pentru toate sursele — body.tronson_id (întreg pozitiv) SAU body.tronson_nu_stiu
//                (boolean), opțional; ambele = 400. „Rezervor șantier”: trimis RPC-ului (p_tronson_id / p_tronson_nu_stiu, intră în cheia cererii);
//                Rompetrol / Alte stații: verificat pe fn_tronsoane_santier ÎNAINTE de bon / poze, apoi scris la INSERT (garda BD = plasa finală).
//                Refuzul = 409 cod TRONSON_INVALID (nimic scris). Fără tronson, cererile spre BD sunt identice cu v11.
//                Varianta B (decizia owner-ului 08.12.2026): la „bon comun nou” (bon_mode = creeaza_bon) tronsonul NU se acceptă din QR — cererea cu
//                tronson (tronson_id sau tronson_nu_stiu) se refuză ÎNAINTEA oricărei scrieri (nici bon, nici poze, nici alimentare): 400
//                TRONSON_BON_COMUN_NOU; tronsonul se completează din Logistică. Bonul comun nou + alimentarea nu sunt atomice (RPC separat = datorie
//                separată), deci tronsonul nu are voie să poată pica alimentarea DUPĂ ce bonul s-a scris. Fără tronson: calea veche, neschimbată.
// 29.12.2026 v13: CHEIA CERERII și la Rompetrol / Alte stații („individual” și „leagă de bon”): qr_cerere_id (UUID) scris la INSERT, pe
//                coloana și indexul unic existente (logistica_alimentari_qr_cerere_id_key, 20270210b). Retrimiterea cu aceeași cheie: aceleași
//                date = succes cu alimentarea existentă (deja: true), fără rând / fișier nou, fără limita pe oră; date diferite = 409 CERERE_ALTA.
//                Fără cheie (pagini vechi) și „bon comun nou” (două scrieri netranzacționale): exact calea de dinainte. Rezervorul: neschimbat.
//                r2: cu cheia, orice refuz de după citirea cheii (bon închis / fără litri, limita pe oră, tronson…) recitește întâi cheia
//                (refuzDupaCheie: a doua cerere identică din cursă primește „deja”, nu un refuz); pozele nu intră în identitatea cererii.
// 02.07.2026 v10: protecție ore↔km — kilometraj introdus greșit în câmpul ore (vehicule cu plăcuță)
//                se mută automat în km; valori peste plafonul BD nu mai pică pe constraint.
// 07.06.2026 v9: prag auto-inchidere bon comun 0.5L → 5L
// 07.06.2026 v8: + site_id la INSERT bon comun
// 28.05.2026 v6: + ore/km bord | v5: + site_id alimentare | v4: BON COMUN

import { createClient } from "jsr:@supabase/supabase-js@2";
// F04 r3 (09.12.2026, review jak F05 r2 P1): limita pe PIN-uri greșite + rezervarea încercării = O SINGURĂ definiție, comună cu
// qr-bon-comun-lookup (bugetul de încercări e comun; nicio cale care confirmă / infirmă PIN-ul fără încercare numărată)
import { elibereazaRezervarePin, FEREASTRA_PIN_MIN, limitaEsecuriPin, numarValid, rezervaIncercarePin } from "../_shared/qrPinLimita.ts";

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

export const MESAJ_TRONSON_INVALID = "Tronsonul ales nu mai e în lista șantierului (nimic înregistrat). Reîncarcă pagina și alege din nou tronsonul sau «nu știu».";

/**
 * Tronsonul din cerere (08.12.2026, migrarea 20270213a): tronson_id = întreg pozitiv sau lipsă; tronson_nu_stiu = boolean sau lipsă.
 * Ambele = formă invalidă. null = formă invalidă (400); altfel { id, nuStiu } (id null = fără tronson).
 */
export function citesteTronson(body: { tronson_id?: unknown; tronson_nu_stiu?: unknown }): { id: number | null; nuStiu: boolean } | null {
  const t = body?.tronson_id, n = body?.tronson_nu_stiu;
  if (t != null && !(typeof t === "number" && Number.isSafeInteger(t) && t > 0)) return null;
  if (n != null && typeof n !== "boolean") return null;
  const id = t == null ? null : t as number, nuStiu = n === true;
  if (id != null && nuStiu) return null;
  return { id, nuStiu };
}

// Varianta B (08.12.2026): la bon comun nou tronsonul nu vine din QR
export const MESAJ_TRONSON_BON_COMUN_NOU = "La bon comun nou, tronsonul se completează din Logistică. Trimite fără tronson (nimic nu s-a înregistrat).";

export const MESAJ_NECUNOSCUT_PAGINA_VECHE = "Nu știm dacă alimentarea s-a salvat. Întreabă biroul înainte să trimiți din nou (reîncarcă pagina pentru varianta nouă).";

// Răspunsurile RPC-ului fn_qr_alimentare_oscar care nu scriu nimic → mesaj pentru șofer + cod HTTP (4xx = sigur nescris)
export function mesajRefuzOscar(r: { cod?: string; rezervor?: string; stoc?: number | string; numar?: number }): { status: number; mesaj: string } {
  switch (r?.cod) {
    case "FARA_REZERVOR": return { status: 409, mesaj: "Șantierul ales nu are rezervor Gazpet legat. Alege altă sursă sau contactează biroul." };
    case "MAI_MULTE_REZERVOARE": return { status: 409, mesaj: `Șantierul ales are ${r.numar ?? "mai multe"} rezervoare active — biroul trebuie să lase unul singur. Contactează biroul.` };
    case "REZERVOR_SCHIMBAT": return { status: 409, mesaj: "Rezervorul șantierului tocmai s-a schimbat. Apasă din nou «Trimite»." };
    case "STOC_INSUFICIENT": return { status: 409, mesaj: `Stoc insuficient în ${r.rezervor ?? "rezervor"} (${r.stoc ?? 0} L) — contactează biroul.` };
    case "UTILAJ_INVALID": return { status: 404, mesaj: "Utilaj inexistent — contactează biroul." };
    case "FOTO_INVALIDA": return { status: 400, mesaj: "Poza pompei nu e validă. Fă din nou poza sau trimite fără ea." };
    case "SANTIER_INVALID": return { status: 400, mesaj: "Șantier invalid. Alege din nou șantierul." };
    case "SANTIER_INACTIV": return { status: 400, mesaj: "Șantierul ales e închis. Alege alt șantier sau contactează biroul." };
    case "CANTITATE_INVALIDA": return { status: 400, mesaj: "Cantitate invalidă (0.1-2000 L, cel mult 2 zecimale)" };
    case "CITIRE_BORD_LIPSA": return { status: 400, mesaj: "Scrie orele sau km de la bord." };
    case "CITIRE_BORD_INVALIDA": return { status: 400, mesaj: "Orele / km de la bord nu sunt valide." };
    case "CERERE_ALTA": return { status: 409, mesaj: "Trimiterea aceasta a fost deja înregistrată cu alte date. Întreabă biroul înainte să mai trimiți." };
    case "CERERE_LIPSA": case "DATE_LIPSA": return { status: 400, mesaj: "Pagina e veche — reîncarcă pagina și trimite din nou." };
    case "TRONSON_INVALID": return { status: 409, mesaj: MESAJ_TRONSON_INVALID };
    default: return { status: 500, mesaj: "Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează." };
  }
}

// F04 (audit edge 09.12.2026): limita pe oră se ține pe ȘOFERUL autentificat (sofer_id_match = employee_id), nu pe PIN-ul brut — PIN-ul
// nu se mai scrie în jurnal. Succesele vechi au și ele sofer_id_match, deci numărătoarea continuă. Eroarea citirii NU mai devine „0”:
// { eroare: true } → refuz distinct (503), nimic scris (L18).
// deno-lint-ignore no-explicit-any
async function checkRateLimit(supabase: any, active_id: number, sofer_id: unknown): Promise<{ ok: boolean, count: number, eroare?: boolean }> {
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const { count, error } = await supabase
    .from("logistica_qr_submit_log")
    .select("id", { count: "exact", head: true })
    .eq("active_id", active_id).eq("sofer_id_match", sofer_id)
    .eq("rezultat", "success").gte("created_at", since)
    // r2: reconcilierea unei cereri deja salvate (jurnalizată cu nota „deja…”) nu e o alimentare nouă: nu intră în limită.
    // Succesele obișnuite au error_msg NULL (toate căile), deci numărătoarea lor e cea de până acum.
    .is("error_msg", null);
  if (error || !numarValid(count)) return { ok: false, count: 0, eroare: true };
  return { ok: count < 5, count };
}

// F04: limita DURABILĂ pe PIN-uri greșite (15 min, 10 pe utilaj, 10 pe IP), verificată ÎNAINTEA PIN-ului, și rezervarea încercării
// ÎNAINTEA verificării PIN-ului — ambele în _shared/qrPinLimita.ts (r3: definiția comună cu qr-bon-comun-lookup; numarValid tot de acolo).
export const MESAJ_LIMITA_INDISPONIBILA = "Verificarea limitei de trimiteri nu a mers (nimic înregistrat). Încearcă din nou peste un minut.";
const MESAJ_PIN_INDISPONIBIL = "Verificarea PIN-ului nu a mers (nimic înregistrat). Încearcă din nou peste un minut.";

// F04: jurnalul NU mai primește PIN-ul (pin_provided rămâne NULL pe rândurile noi); identificatorul fără secret = sofer_id_match, după PIN.
// deno-lint-ignore no-explicit-any
async function logAudit(supabase: any, data: any) {
  try {
    await supabase.from("logistica_qr_submit_log").insert({
      active_id: data.active_id ?? null, pin_provided: null,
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

// Poza contorului pompei la „rezervor” (r2, Jakarinos r1 P2): calea = <activ>/oscar_<cheie>_<sha256 al conținutului>.<ext>, deci
// aceeași cale = aceeași cheie ȘI aceeași poză; altă poză cu aceeași cheie = altă cale = CERERE_ALTA în RPC (care verifică și forma căii).
// { cale, binary, ext } sau { eroare: "poza_invalida" }.
export async function calePozaPompaOscar(active_id: number, cerere: string, foto_base64: string): Promise<{ cale?: string; binary?: Uint8Array; ext?: string; eroare?: string }> {
  let binary: Uint8Array<ArrayBuffer>;
  try {
    const base64Clean = foto_base64.replace(/^data:image\/\w+;base64,/, "");
    binary = Uint8Array.from(atob(base64Clean), c => c.charCodeAt(0));
  } catch (_) { return { eroare: "poza_invalida" }; }
  if (binary.length === 0 || binary.length > 5 * 1024 * 1024) return { eroare: "poza_invalida" };
  const ext = foto_base64.startsWith("data:image/png") ? "png" : "jpg";
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", binary))].map(b => b.toString(16).padStart(2, "0")).join("");
  return { cale: `${active_id}/oscar_${cerere.toLowerCase()}_${sha}.${ext}`, binary, ext };
}

// Urcarea pozei pe calea de mai sus; fișierul existent pe aceeași cale = același conținut (sha256 în nume). { cale } sau { eroare }.
// deno-lint-ignore no-explicit-any
export async function uploadFotoPompaOscar(supabase: any, active_id: number, cerere: string, foto_base64: string): Promise<{ cale?: string; eroare?: string }> {
  const p = await calePozaPompaOscar(active_id, cerere, foto_base64);
  if (p.eroare || !p.cale || !p.binary) return { eroare: p.eroare ?? "poza_invalida" };
  const { cale, binary, ext } = p;
  try {
    const { error } = await supabase.storage.from("qr-bonuri").upload(cale, binary, {
      contentType: ext === "png" ? "image/png" : "image/jpeg", upsert: false,
    });
    if (!error) return { cale };
    const exista = String(error.statusCode ?? "") === "409" || /already exists|duplicate/i.test(String(error.message ?? ""));
    return exista ? { cale } : { eroare: "upload" };
  } catch (_) { return { eroare: "upload" }; }
}

// ── Cheia cererii la Rompetrol / Alte stații (v13, 29.12.2026) ──────────────────────────────────────────────────────────────────────────
// Indexul unic al cheii (constrângerea din 20270210b): DOAR un 23505 pe el înseamnă „cheia există deja” (alt 23505 rămâne eroare).
export const INDEX_CHEIE_CERERE = "logistica_alimentari_qr_cerere_id_key";
// Coloanele rândului existent comparate cu cererea (utilaj, șofer, sursă, litri, șantier, bon, tronson, ore / km) + ce intră în răspuns
export const COLOANE_CERERE_STATIE = "id, active_id, qr_sofer_id, qr_sursa, cantitate_litri, site_id, bon_comun_id, tronson_id, tronson_nu_stiu, " +
  "ore_la_alimentare, km_la_alimentare, qr_status";
// Cheia se aplică doar acolo unde alimentarea e UN singur INSERT; „bon comun nou” (bon + alimentare, netranzacțional) rămâne fără cheie.
export const cheiaSeAplica = (sursa: unknown, mode: unknown) =>
  (sursa === "rompetrol" || sursa === "benzinarie") && (mode === "individual" || mode === "leaga_bon");
// numeric(10,2) în BD: două cantități cu aceeași valoare la 2 zecimale dau același rând
const sutimi = (x: unknown) => Math.round(Number(x) * 100);
const nrSauNull = (x: unknown) => (x == null ? null : Number(x));

// Pozele cu cheia cererii: calea = <activ>/<sursa>_<cheie>_<tip>_<sha256 al conținutului>.<ext> → retrimiterea aceleiași poze (după un
// rezultat necunoscut, înaintea INSERT-ului, sau cererea care pierde cursa) nu face un al doilea fișier: fișierul existent pe cale = același
// conținut. Eșecul urcării = fără poză (null), exact ca uploadFoto (comportamentul de azi al acestor surse).
// deno-lint-ignore no-explicit-any
export async function uploadFotoCuCheie(supabase: any, active_id: number, sursa: string, cheie: string, tip: string, foto_base64: string): Promise<string | null> {
  try {
    const base64Clean = foto_base64.replace(/^data:image\/\w+;base64,/, "");
    const binary = Uint8Array.from(atob(base64Clean), c => c.charCodeAt(0));
    if (binary.length === 0 || binary.length > 5 * 1024 * 1024) return null;
    const ext = foto_base64.includes("image/png") ? "png" : "jpg";
    const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", binary))].map(b => b.toString(16).padStart(2, "0")).join("");
    const cale = `${active_id}/${sursa}_${cheie}_${tip}_${sha}.${ext}`;
    const { error } = await supabase.storage.from("qr-bonuri").upload(cale, binary, {
      contentType: ext === "png" ? "image/png" : "image/jpeg", upsert: false,
    });
    if (!error) return cale;
    const exista = String(error.statusCode ?? "") === "409" || /already exists|duplicate/i.test(String(error.message ?? ""));
    return exista ? cale : null;
  } catch (_) { return null; }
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
  // Tronsonul (v12, 08.12.2026): opțional, pentru toate sursele; forma invalidă = refuz sigur, nimic scris
  const tronson = citesteTronson(body);
  if (!tronson) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "tronson invalid (forma)" });
    return json({ error: "Tronson invalid — reîncarcă pagina și alege din nou.", cod: "TRONSON_INVALID" }, 400);
  }
  // doar câmpurile setate se trimit spre BD: fără tronson, cererea e identică cu cea de dinainte (merge și cu RPC-ul / tabelul fără coloane noi)
  const cuTronson = tronson.id != null || tronson.nuStiu;
  // Varianta B (owner 08.12.2026): bon comun nou + tronson = refuz sigur ÎNAINTEA oricărei scrieri (PIN, bon, poze, alimentare); doar jurnalul
  // de trimiteri, ca la celelalte refuzuri de formă. Aceeași condiție ca ramura care creează bonul (mode === "creeaza_bon").
  if (mode === "creeaza_bon" && cuTronson) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "tronson la bon comun nou (varianta B)" });
    return json({ error: MESAJ_TRONSON_BON_COMUN_NOU, cod: "TRONSON_BON_COMUN_NOU" }, 400);
  }
  // „Rezervor șantier” (v11): șantierul e obligatoriu; cheia cererii, dacă vine, trebuie să fie un UUID.
  // Tranziția (r2, Jakarinos r1): pagina VECHE (încă în cache pe telefoane cât se publică pagina nouă) nu trimite cheia → serverul pune una
  // nouă, o dată pe trimitere: alimentarea merge ca înainte (fără retrimitere sigură, exact ca până acum), deci deploy-ul nu întrerupe sursa.
  let cerereOscar: string | null = null;
  let cerereDinPagina = false;
  if (qr_sursa === "oscar") {
    const cheieValida = typeof qr_cerere_id === "string" && RE_UUID.test(qr_cerere_id);
    if ((qr_cerere_id != null && !cheieValida) || siteIdVal == null) {
      await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "oscar: cerere / santier invalid" });
      return json({ error: "Pagina e veche — reîncarcă pagina și trimite din nou." }, 400);
    }
    cerereDinPagina = cheieValida;
    cerereOscar = cheieValida ? String(qr_cerere_id).toLowerCase() : crypto.randomUUID();
  }
  // v13: cheia la Rompetrol / Alte stații („individual” / „leagă de bon”). Lipsă (null / absentă) = pagina veche, calea de dinainte;
  // prezentă dar nu UUID = 400, nimic citit / scris în afara jurnalului. La „bon comun nou” cheia NU se folosește (nici verificată).
  let cheieStatie: string | null = null;
  if (cheiaSeAplica(qr_sursa, mode) && qr_cerere_id != null) {
    if (typeof qr_cerere_id !== "string" || !RE_UUID.test(qr_cerere_id)) {
      await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "cheie: cerere invalida" });
      return json({ error: "Pagina e veche — reîncarcă pagina și trimite din nou.", cod: "CERERE_INVALIDA" }, 400);
    }
    cheieStatie = qr_cerere_id.toLowerCase();
  }

  const { data: utilaj, error: utilajErr } = await supabase
    .from("logistica_active")
    .select("id, marca, model, nr_inmatriculare, cod_intern, deep_sleep, vandut, non_motor")
    .eq("id", active_id).maybeSingle();
  // r4 (Jakarinos r3): la rezervor cu cheia paginii, o EROARE de citire (nu „utilaj inexistent”) e rezultat necunoscut, nu refuz:
  // cererea poate fi deja salvată; aceeași cheie la retrimitere
  // v13: aceeași regulă pentru Rompetrol / Alte stații cu cheia paginii (cererea poate fi deja salvată → necunoscut, nu refuz sigur)
  const reconciliere = (qr_sursa === "oscar" && cerereDinPagina) || cheieStatie != null;
  const necunoscutInainte = async (ce: string) => {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `${cheieStatie ? "cheie" : "oscar"}: ${ce} a picat` });
    return json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 503);
  };
  if (utilajErr && reconciliere) return await necunoscutInainte("citirea utilajului");
  if (utilajErr || !utilaj) {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "not found" });
    return new Response(JSON.stringify({ error: "Utilaj inexistent" }), { status: 404, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }
  const utilajInactiv = !!(utilaj.vandut || utilaj.deep_sleep || utilaj.non_motor);
  const refuzInactiv = async () => {
    await logAudit(supabase, { active_id, pin, ip, ua, cantitate, qr_sursa, rezultat: "utilaj_invalid", error_msg: "inactiv" });
    return new Response(JSON.stringify({ error: "Utilajul nu mai e activ - contactează biroul" }), { status: 403, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  };
  // r3 (Jakarinos r2 P2): la rezervor, cu cheia paginii, refuzul pentru utilaj inactiv vine DUPĂ PIN și căutarea cererii — o alimentare deja
  // salvată (răspuns pierdut) se reconciliază și dacă între timp utilajul a fost scos din uz; o alimentare NOUĂ rămâne refuzată (mai jos).
  if (utilajInactiv && !reconciliere) return await refuzInactiv();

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

  // F04: limita pe PIN-uri greșite ÎNAINTEA verificării PIN-ului, pe toate căile. r2 (jak F04 r1 P1): la reconciliere (rezervor cu cheia
  // paginii) cererea poate fi DEJA salvată, iar căutarea ei vine abia după PIN → blocarea / limita indisponibilă = rezultat NECUNOSCUT
  // (503, necunoscut: true, „apasă din nou, nu se dublează” — aceeași cheie, mai târziu), nu „nimic înregistrat”.
  const lp = await limitaEsecuriPin(supabase, active_id, ip);
  if (!lp.ok && reconciliere) return await necunoscutInainte(lp.eroare ? "limita pin (citirea)" : "limita pin (blocat)");
  if (lp.eroare) {
    await logAudit(supabase, { active_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "limita pin: verificarea a picat" });
    return json({ error: MESAJ_LIMITA_INDISPONIBILA, cod: "LIMITA_INDISPONIBILA" }, 503);
  }
  if (!lp.ok) {
    await logAudit(supabase, { active_id, ip, ua, cantitate, qr_sursa, rezultat: "rate_limited", error_msg: "pin: prea multe incercari gresite" });
    return json({ error: `Prea multe PIN-uri greșite. Așteaptă ${FEREASTRA_PIN_MIN} minute sau contactează biroul.`, cod: "PIN_BLOCAT" }, 429);
  }

  // r3 (jak F05 r2 P1): încercarea se numără ÎNAINTEA verificării PIN-ului — rândul „pin_invalid / no match” se scrie întâi (rezervare);
  // dacă scrierea pică, PIN-ul NU se verifică (același răspuns pentru PIN bun și greșit). Înainte, „PIN greșit” = 401 chiar dacă
  // jurnalizarea încercării picase (logAudit ignoră erorile) → încercări nenumărate.
  const rezervare = await rezervaIncercarePin(supabase, { active_id, ip, ua, cantitate, qr_sursa, geo_lat, geo_lng });
  if (rezervare === null && reconciliere) return await necunoscutInainte("jurnalul incercarii pin");
  if (rezervare === null) return json({ error: MESAJ_PIN_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);

  const { data: soferiData, error: pinErr } = await supabase.rpc("fn_qr_lookup_pin", { p_pin: pin });
  // r2 (jak F04 r1 P2): o eroare / un răspuns nevalid al verificării PIN-ului NU e „PIN greșit” — r3: rezervarea se eliberează
  // (altfel căderea RPC-ului ar umple contorul și ar bloca PIN-uri bune). Reconcilierea: necunoscut (ca înainte); restul: 503 distinct.
  const pinIndisponibil = !!pinErr || !Array.isArray(soferiData);
  if (pinIndisponibil) await elibereazaRezervarePin(supabase, rezervare, "indisponibil");
  if (pinIndisponibil && reconciliere) return await necunoscutInainte("verificarea PIN-ului");
  if (pinIndisponibil) {
    await logAudit(supabase, { active_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "pin: verificarea a picat" });
    return json({ error: MESAJ_PIN_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);
  }
  const sofer = soferiData.length > 0 ? soferiData[0] : null;
  // PIN greșit: rândul rezervat rămâne numărat (nu se mai scrie un al doilea rând „no match”)
  if (!sofer) return new Response(JSON.stringify({ error: "PIN invalid sau inactiv" }), { status: 401, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  // PIN bun: rezervarea nu mai e o încercare greșită (dacă eliberarea pică, rămâne numărată — conservator)
  await elibereazaRezervarePin(supabase, rezervare, "ok");

  // r2 (Jakarinos r1 P1): retrimiterea unei cereri DEJA salvate (răspunsul s-a pierdut) se reconciliază chiar dacă limita pe oră e atinsă
  // (sau utilajul a fost scos din uz între timp): nu e o alimentare nouă. Doar după PIN; doar pentru cheia trimisă de pagină.
  // r3 (Jakarinos r2 P1): citirea picată NU înseamnă „nesalvată”: rezultat necunoscut (5xx), aceeași cheie la retrimitere, nimic scris.
  let cerereSalvata = false;
  if (qr_sursa === "oscar" && cerereDinPagina) {
    const { data: ex, error: exErr } = await supabase.from("logistica_alimentari").select("id").eq("qr_cerere_id", cerereOscar).maybeSingle();
    if (exErr) {
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "oscar: cautarea cererii a picat" });
      return json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 503);
    }
    cerereSalvata = !!ex;
  }
  // ── v13: Rompetrol / Alte stații cu cheia cererii ─────────────────────────────────────────────────────────────────────────────────────
  // Închiderea automată a bonului comun (≤ 5 L rămași). Cu cheia: CAS pe „deschis” — reluarea (retrimitere / cursa pierdută) o completează
  // dacă prima cerere a căzut între INSERT și închidere, fără să rescrie un bon deja închis. Fără cheie: exact actualizarea de dinainte.
  const inchideBonDacaGol = async (bonId: number, doarDeschis: boolean) => {
    const { data: bonStatus } = await supabase.from("v_bonuri_comune_status").select("litri_ramasi").eq("id", bonId).maybeSingle();
    if (bonStatus && Number(bonStatus.litri_ramasi) <= PRAG_INCHIDERE_BON_LITRI) {
      const upd = supabase.from("logistica_bonuri_comune").update({ status: "inchis", inchis_la: new Date().toISOString() }).eq("id", bonId);
      await (doarDeschis ? upd.eq("status", "deschis") : upd);
    }
  };
  const textBonRamas = async (bonId: number) => {
    const { data: bs } = await supabase.from("v_bonuri_comune_status").select("litri_ramasi, total_litri_bon, nr_utilaje").eq("id", bonId).maybeSingle();
    return bs ? ` ${Number(bs.litri_ramasi)}L rămași din ${Number(bs.total_litri_bon)}L (${bs.nr_utilaje} utilaje).` : "";
  };
  // „Aceeași cerere” = rândul cheii are aceleași date ca cererea: utilaj, șofer, sursă, litri (la 2 zecimale, ca în BD), șantier, ore / km
  // (după protecția ore↔km de mai sus, ca la scriere), tronson, bon. Rândul altei surse (inclusiv rezervorul) / altui utilaj = „alta”.
  // r2 (decizia coordonatorului 29.12.2026, jak #1554 r1): POZELE NU fac parte din identitatea cererii. După reîncărcarea paginii (poza nu se
  // păstrează pe telefon) șoferul refotografiază ACELAȘI bon → alt fișier, alt sha256; un 409 l-ar bloca degeaba. Aceleași date + altă poză =
  // „deja”: rândul (și poza lui) rămâne neschimbat, nicio urcare nouă (răspunsul pleacă înaintea urcării). Doar în cursa pierdută la INSERT
  // poza celei de-a doua cereri poate fi deja urcată pe calea ei (cheie + sha) și rămâne nelegată — nu se șterge (L05).
  // deno-lint-ignore no-explicit-any
  const comparaCerereStatie = async (ex: any): Promise<"aceeasi" | "alta" | "eroare"> => {
    const egale = nrSauNull(ex.active_id) === active_id && nrSauNull(ex.qr_sofer_id) === nrSauNull(sofer.employee_id) && ex.qr_sursa === qr_sursa
      && sutimi(ex.cantitate_litri) === sutimi(cantitate) && nrSauNull(ex.site_id) === siteIdVal
      && nrSauNull(ex.ore_la_alimentare) === oreVal && nrSauNull(ex.km_la_alimentare) === kmVal
      && nrSauNull(ex.tronson_id) === tronson.id && (ex.tronson_nu_stiu === true) === tronson.nuStiu;
    if (!egale) return "alta";
    if (mode === "individual") return ex.bon_comun_id == null ? "aceeasi" : "alta";
    // „leagă de bon”: același bon — id-ul are prioritate (ca la scriere); codul se compară pe bonul RÂNDULUI, oricare i-ar fi starea acum
    // (chiar prima trimitere poate să-l fi închis), deci nu prin căutarea „bon deschis cu codul”
    if (ex.bon_comun_id == null) return "alta";
    if (bon_comun_id && Number.isInteger(bon_comun_id)) return nrSauNull(ex.bon_comun_id) === bon_comun_id ? "aceeasi" : "alta";
    if (bon_cod && /^\d{3,6}$/.test(String(bon_cod))) {
      const { data: b, error: bErr } = await supabase.from("logistica_bonuri_comune").select("cod_bon").eq("id", ex.bon_comun_id).maybeSingle();
      if (bErr) return "eroare";
      return b && String(b.cod_bon) === String(bon_cod) ? "aceeasi" : "alta";
    }
    return "alta";
  };
  // Răspunsul pentru cheia deja salvată (retrimitere sau cursa pierdută la INSERT): aceleași date = succesul alimentării EXISTENTE (fără rând /
  // fișier nou; jurnalizat „deja…”, deci în afara limitei pe oră); date diferite = 409 CERERE_ALTA, fără nimic din rândul altei cereri.
  // deno-lint-ignore no-explicit-any
  const raspunsCerereExistenta = async (ex: any, cale: string) => {
    const c = await comparaCerereStatie(ex);
    if (c === "eroare") {
      await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `cheie: compararea cererii a picat (${cale})` });
      return json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 503);
    }
    if (c === "alta") {
      await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `cheie: CERERE_ALTA (${cale})` });
      return json({ error: mesajRefuzOscar({ cod: "CERERE_ALTA" }).mesaj, cod: "CERERE_ALTA" }, 409);
    }
    if (ex.bon_comun_id) await inchideBonDacaGol(Number(ex.bon_comun_id), true);
    await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, cantitate, qr_sursa, rezultat: "success", alimentare_id: ex.id, ip, ua,
      geo_lat: geo_lat ?? null, geo_lng: geo_lng ?? null, error_msg: "deja inregistrata (aceeasi cerere)" });
    const bonRamas = ex.bon_comun_id ? await textBonRamas(Number(ex.bon_comun_id)) : "";
    return json({
      success: true,
      alimentare_id: ex.id,
      sofer_nume: sofer.nume,
      utilaj: `${utilaj.marca} ${utilaj.model} (${utilaj.nr_inmatriculare || utilaj.cod_intern})`,
      cantitate_litri: cantitate,
      sursa: qr_sursa,
      status: ex.qr_status ?? null,
      bon_comun_cod: null,
      bon_mode: mode,
      deja: true,
      cu_cheie: true,
      message: `✅ Alimentarea era deja înregistrată (nu s-a dublat): ${cantitate}L.${bonRamas}`,
    }, 200);
  };
  // v13: citirea rândului cheii (Rompetrol / Alte stații). { ex } = rândul sau null (cheie liberă); { eroare: true } = citirea a picat.
  // deno-lint-ignore no-explicit-any
  const citesteRandCheie = async (): Promise<{ ex?: any; eroare?: true }> => {
    const { data, error } = await supabase.from("logistica_alimentari").select(COLOANE_CERERE_STATIE).eq("qr_cerere_id", cheieStatie).maybeSingle();
    return error ? { eroare: true } : { ex: data ?? null };
  };
  const necunoscutCheie = async (ce: string) => {
    await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `cheie: ${ce} a picat` });
    return json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 503);
  };
  // r2 (jak #1554 r1 P2) — SINGURUL loc pentru refuzurile de DUPĂ citirea cheii: două cereri identice pot citi amândouă cheia ca liberă; prima
  // salvează (și poate închide bonul, consuma litrii lui sau ultima trimitere din limita pe oră), iar a doua ar primi un refuz („bon închis”,
  // „litri insuficienți”, 429 …) deși alimentarea EI e deja salvată. Deci, cu cheia, ORICE refuz de aici până la INSERT recitește întâi cheia:
  // există = același răspuns ca la retrimitere („deja” / CERERE_ALTA); citirea picată = 503 necunoscut; liberă = refuzul cerut.
  // Fără cheie (pagini vechi, bon comun nou, rezervor): refuzul de dinainte, neschimbat.
  const refuzDupaCheie = async (refuz: () => Response | Promise<Response>, ce: string): Promise<Response> => {
    if (!cheieStatie) return await refuz();
    const r = await citesteRandCheie();
    if (r.eroare) return await necunoscutCheie(`recitirea inaintea refuzului (${ce})`);
    if (r.ex) return await raspunsCerereExistenta(r.ex, `recitire: ${ce}`);
    return await refuz();
  };
  // v13: Rompetrol / Alte stații cu cheia paginii — căutarea rândului cheii DUPĂ PIN (nimic despre cererea existentă înaintea PIN-ului);
  // citirea picată = necunoscut (503), nu „nesalvată” → nicio scriere oarbă
  // deno-lint-ignore no-explicit-any
  let existentaStatie: any = null;
  if (cheieStatie) {
    const r = await citesteRandCheie();
    if (r.eroare) return await necunoscutCheie("cautarea cererii");
    existentaStatie = r.ex;
    cerereSalvata = !!r.ex;
  }
  if (utilajInactiv && !cerereSalvata) return await refuzDupaCheie(refuzInactiv, "utilaj inactiv");

  const rl: { ok: boolean; count: number; eroare?: boolean } = cerereSalvata ? { ok: true, count: 0 } : await checkRateLimit(supabase, active_id, sofer.employee_id);
  if (rl.eroare) {
    return await refuzDupaCheie(async () => {
      await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "limita ora: verificarea a picat" });
      return json({ error: MESAJ_LIMITA_INDISPONIBILA, cod: "LIMITA_INDISPONIBILA" }, 503);
    }, "limita ora indisponibila");
  }
  if (!rl.ok) {
    return await refuzDupaCheie(async () => {
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "rate_limited", error_msg: `${rl.count}/5` });
      return new Response(JSON.stringify({ error: "Prea multe submituri. Așteaptă 60 min sau contactează biroul." }), { status: 429, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
    }, "limita ora");
  }

  // ── „Rezervor șantier” (v11): un singur RPC face alegerea rezervorului, stocul și scrierea (nimic scris aici) ──
  if (qr_sursa === "oscar" && cerereOscar) {
    // r3 (Jakarinos r2 P1): rezultatul necunoscut — cu cheia paginii: „apasă din nou, nu se dublează” (aceeași cheie);
    // pagina veche (cheie pusă de server, alta la fiecare trimitere): FĂRĂ promisiunea retrimiterii sigure — verificare la birou întâi.
    const necunoscut = (status: number) => cerereDinPagina
      ? json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, status)
      : json({ error: MESAJ_NECUNOSCUT_PAGINA_VECHE }, status);
    let fotoPompa: string | null = null;
    if (foto_pompa_base64) {
      // cererea deja salvată: doar calea (cheie + sha256), fără urcare — reconcilierea nu depinde de Storage (r2); altfel urcarea
      const u = cerereSalvata
        ? await calePozaPompaOscar(active_id, cerereOscar, String(foto_pompa_base64))
        : await uploadFotoPompaOscar(supabase, active_id, cerereOscar, String(foto_pompa_base64));
      if (u.eroare) {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar: poza pompei ${u.eroare}` });
        // nimic scris încă (RPC-ul nu a fost chemat): poza neurcată = refuz sigur, poți retrimite
        return u.eroare === "poza_invalida"
          ? json({ error: "Poza pompei nu poate fi citită. Fă din nou poza sau trimite fără ea." }, 400)
          : json({ error: "Poza pompei nu s-a putut urca (nimic înregistrat). Încearcă din nou sau trimite fără poză." }, 503);
      }
      fotoPompa = u.cale ?? null;
    }
    const { data: r, error: rErr } = await supabase.rpc("fn_qr_alimentare_oscar", {
      p_cerere: cerereOscar, p_active_id: active_id, p_site_id: siteIdVal, p_cantitate: cantitate, p_sofer_id: sofer.employee_id,
      p_ore: oreVal, p_km: kmVal, p_geo_lat: geo_lat ?? null, p_geo_lng: geo_lng ?? null, p_foto_pompa: fotoPompa, p_user_agent: ua,
      p_observatii: `[QR] Șofer: ${sofer.nume}`,
      // tronsonul (20270213a) intră în comparația cheii; trimis doar când e ales (altfel apelul e cel de dinainte)
      ...(cuTronson ? { p_tronson_id: tronson.id, p_tronson_nu_stiu: tronson.nuStiu } : {}),
    });
    if (rErr) {
      // funcția lipsește (migrarea neaplicată) = sigur nescris; orice altă eroare (rețea, 5xx, timeout) = NECUNOSCUT: aceeași cheie la retrimitere
      const lipsa = rErr.code === "PGRST202" || rErr.code === "42883";
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar rpc ${rErr.code ?? ""}`.trim() });
      return lipsa
        ? json({ error: "Alimentarea din rezervor nu e disponibilă încă — alege altă sursă sau contactează biroul." }, 503)
        : necunoscut(500);
    }
    if (!r || r.ok !== true) {
      const m = mesajRefuzOscar(r || {});
      await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `oscar: ${r?.cod ?? "raspuns invalid"}` });
      return m.status >= 500 ? necunoscut(m.status) : json({ error: m.mesaj, cod: r?.cod ?? null }, m.status);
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

  if (cheieStatie && existentaStatie) return await raspunsCerereExistenta(existentaStatie, "retrimitere");

  // Tronsonul, Rompetrol / Alte stații (v12): verificat ÎNAINTEA oricărei scrieri (bonul comun, pozele), pe aceeași definiție ca pagina
  // (fn_tronsoane_santier, L19); garda din BD (trigger-ul) rămâne plasa finală la INSERT. Citirea picată = nimic scris, refuz sigur (503).
  // r2: refuzurile de aici până la INSERT trec prin refuzDupaCheie (cu cheia: recitirea cheii întâi; fără cheie: neschimbate).
  if (tronson.id != null) {
    if (siteIdVal == null) {
      return await refuzDupaCheie(async () => {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "tronson fara santier" });
        return json({ error: MESAJ_TRONSON_INVALID, cod: "TRONSON_INVALID" }, 409);
      }, "tronson fara santier");
    }
    // r2 (Jakarinos r1 P2): interogare EXACTĂ pe tronson (filtru pe rezultatul funcției), nu lista întreagă: 0 rânduri = sigur nu e în listă,
    // 1 rând = e; orice altceva (eroare, formă greșită, mai multe rânduri) = verificare incompletă → 503, nimic scris (nu „tronson invalid”)
    const { data: lt, error: ltErr } = await supabase.rpc("fn_tronsoane_santier", { p_site_id: siteIdVal })
      .eq("tronson_id", tronson.id).eq("site_id", siteIdVal);
    // deno-lint-ignore no-explicit-any
    const formaOk = Array.isArray(lt) && lt.length <= 1 && lt.every((x: any) => x && x.tronson_id === tronson.id && x.site_id === siteIdVal);
    if (ltErr || !formaOk) {
      return await refuzDupaCheie(async () => {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `tronson: verificarea a picat ${ltErr?.code ?? "forma"}`.trim() });
        return json({ error: "Tronsonul nu s-a putut verifica (nimic înregistrat). Încearcă din nou sau alege «nu știu»." }, 503);
      }, "tronson indisponibil");
    }
    if (lt.length === 0) {
      return await refuzDupaCheie(async () => {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "tronson nu e al santierului" });
        return json({ error: MESAJ_TRONSON_INVALID, cod: "TRONSON_INVALID" }, 409);
      }, "tronson invalid");
    }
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
    // r2 (jak #1554 r1 P2): „bon închis” / „litri insuficienți” se pot datora chiar primei trimiteri a aceleiași cereri → refuzDupaCheie
    const refuzBon = (status: number, error: string, ce: string) =>
      refuzDupaCheie(() => new Response(JSON.stringify({ error }), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } }), ce);
    if (bon_comun_id && Number.isInteger(bon_comun_id)) {
      const { data: bon } = await supabase
        .from("v_bonuri_comune_status")
        .select("*").eq("id", bon_comun_id).eq("status", "deschis").maybeSingle();
      if (!bon) return await refuzBon(404, "Bon inexistent sau închis", "bon inchis");
      const ramasi = Number(bon.litri_ramasi);
      if (cantitate > ramasi + 0.5) return await refuzBon(400, `Bonul mai are doar ${ramasi}L disponibili (ceri ${cantitate}L)`, "bon fara litri");
      bonComunId = bon.id;
    } else if (bon_cod && /^\d{3,6}$/.test(String(bon_cod))) {
      const { data: bon } = await supabase
        .from("v_bonuri_comune_status")
        .select("*").eq("cod_bon", String(bon_cod)).eq("status", "deschis").maybeSingle();
      if (!bon) return await refuzBon(404, "Bon inexistent sau închis. Verifică codul.", "bon inchis");
      const ramasi = Number(bon.litri_ramasi);
      if (cantitate > ramasi + 0.5) return await refuzBon(400, `Bonul ${bon_cod} mai are doar ${ramasi}L disponibili (ceri ${cantitate}L)`, "bon fara litri");
      bonComunId = bon.id;
    } else {
      return await refuzBon(400, "Specificați bon_comun_id sau bon_cod", "bon lipsa");
    }
  }

  let fotoPath: string | null = null;
  let fotoPompaPath: string | null = null;
  if (mode === "individual" && cheieStatie) {
    // v13: cu cheia, calea derivată din cheie + conținut (retrimiterea nu face un al doilea fișier); eșecul = fără poză, ca înainte
    if (foto_base64) fotoPath = await uploadFotoCuCheie(supabase, active_id, qr_sursa, cheieStatie, "bon", String(foto_base64));
    if (foto_pompa_base64) fotoPompaPath = await uploadFotoCuCheie(supabase, active_id, qr_sursa, cheieStatie, "pompa", String(foto_pompa_base64));
  } else if (mode === "individual") {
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
  if (cuTronson) { insertData.tronson_id = tronson.id; insertData.tronson_nu_stiu = tronson.nuStiu; }
  // v13: cheia cererii (doar când pagina a trimis-o pe „individual” / „leagă de bon”); fără ea, INSERT-ul e cel de dinainte
  if (cheieStatie) insertData.qr_cerere_id = cheieStatie;

  if (qr_sursa === "rompetrol") {
    insertData.statie_combustibil = bonComunId ? `Rompetrol (bon comun)` : "Rompetrol (pending QR match)";
    insertData.qr_status = "pending_match";
  } else if (qr_sursa === "benzinarie") {
    insertData.statie_combustibil = bonComunId ? `Alte Stații (bon comun)` : "Alte Stații (pending review birou)";
    insertData.qr_status = "review_birou";
  }

  const { data: alim, error: alimErr } = await supabase
    .from("logistica_alimentari").insert(insertData).select("id").single();
  // garda din BD (tronsonul șters / mutat între verificare și scriere): 23514 TRONSON_INVALID = refuz sigur, rândul nu s-a scris
  if (alimErr && alimErr.code === "23514" && /^TRONSON_INVALID/.test(String(alimErr.message ?? ""))) {
    // r4 (Jakarinos r3): fără „salvare fără tronson” (rândul n-ar fi apărut în raport). Varianta B: cu tronson nu se ajunge aici pe „bon comun
    // nou” (refuzat înaintea oricărei scrieri), deci un bon creat în această trimitere nu poate rămâne fără alimentare din cauza tronsonului.
    // Nimic scris, refuz sigur. (Plasa: dacă totuși un bon nou există aici, mesajul îl spune, ca retrimiterea să nu creeze altul.)
    // r2: cu cheia (fără bon nou: cheia nu se aplică la „bon comun nou”), trigger-ul BEFORE INSERT refuză înaintea indexului unic → și acest
    // refuz poate ascunde rândul primei trimiteri: recitirea cheii întâi (refuzDupaCheie)
    if (cheieStatie && !codBonNou) {
      return await refuzDupaCheie(async () => {
        await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: "tronson refuzat de BD" });
        return json({ error: MESAJ_TRONSON_INVALID, cod: "TRONSON_INVALID" }, 409);
      }, "tronson refuzat de BD");
    }
    await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `tronson refuzat de BD${codBonNou ? ` (bon comun ${codBonNou} creat)` : ""}` });
    if (codBonNou) {
      return json({ error: `Bonul comun ${codBonNou} a fost creat, dar alimentarea NU (tronsonul ales nu mai e în lista șantierului). Reîncarcă pagina, alege tronsonul și trimite cu «Leagă de bon» și codul ${codBonNou} — nu crea alt bon.`,
        cod: "TRONSON_INVALID", bon_comun_cod: codBonNou }, 409);
    }
    return json({ error: MESAJ_TRONSON_INVALID, cod: "TRONSON_INVALID" }, 409);
  }
  // v13: două cereri simultane cu aceeași cheie — indexul unic decide. 23505 PE INDEXUL CHEII = cealaltă cerere a scris rândul: se citește și
  // se răspunde ca la retrimitere (aceleași date = „deja”, altele = CERERE_ALTA). Citirea picată / rândul negăsit = necunoscut (503).
  if (alimErr && cheieStatie && alimErr.code === "23505" && String(alimErr.message ?? "").includes(`"${INDEX_CHEIE_CERERE}"`)) {
    const r2 = await citesteRandCheie();
    if (r2.eroare || !r2.ex) return await necunoscutCheie("recitirea dupa 23505");
    return await raspunsCerereExistenta(r2.ex, "cursa");
  }
  // v13: cu cheia, orice altă eroare a INSERT-ului (rețea, timeout, 5xx, alt 23505) = rezultat NECUNOSCUT: retrimiterea cu aceeași cheie
  // găsește rândul sau îl scrie o singură dată (L05)
  if ((alimErr || !alim) && cheieStatie) {
    await logAudit(supabase, { active_id, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: `cheie: insert ${alimErr?.code ?? "fara rand"}`.trim() });
    return json({ error: mesajRefuzOscar({}).mesaj, necunoscut: true }, 500);
  }
  if (alimErr || !alim) {
    await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, ip, ua, cantitate, qr_sursa, rezultat: "error", error_msg: alimErr?.message || "insert failed" });
    return new Response(JSON.stringify({ error: "Eroare salvare. Încearcă din nou." }), { status: 500, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
  }

  // Auto-închidere bon comun dacă rămân <= 5L după alimentare (v13: cu cheia, doar un bon încă deschis — vezi inchideBonDacaGol)
  if (bonComunId) await inchideBonDacaGol(bonComunId, cheieStatie != null);

  await logAudit(supabase, { active_id, pin, sofer_id: sofer.employee_id, cantitate, qr_sursa, rezultat: "success", alimentare_id: alim.id, ip, ua, geo_lat: geo_lat ?? null, geo_lng: geo_lng ?? null });

  const bonRamasMsg = bonComunId ? await textBonRamas(bonComunId) : "";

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
    // v13: pagina află că retrimiterea acestei cereri e sigură (serverul a folosit cheia); fără cheie, răspunsul e cel de dinainte
    ...(cheieStatie ? { deja: false, cu_cheie: true } : {}),
    message: mode === "creeaza_bon"
      ? `✅ Bon comun creat! COD: ${codBonNou}. Alimentare ${cantitate}L înregistrată.${bonRamasMsg}`
      : mode === "leaga_bon"
        ? `✅ Alimentare ${cantitate}L adăugată la bon comun.${bonRamasMsg}`
        : qr_sursa === "rompetrol"
          ? `✅ Alimentare ${cantitate}L Rompetrol (CARD GAZPET) înregistrată.`
          : `✅ Alimentare ${cantitate}L înregistrată. Birou verifică.`
  }), { status: 200, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}
