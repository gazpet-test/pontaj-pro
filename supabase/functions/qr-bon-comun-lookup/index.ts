// QR Bon Comun Lookup - publică (verify_jwt=false)
// 09.12.2026 v4 (F05 r2, review jak r1 P1): lista și căutarea cer CAPABILITATEA șoferului — PIN-ul lui (același ca la trimitere), verificat
//                pe server ÎNAINTEA oricărei citiri de bonuri, cu limita pe PIN-uri greșite (aceeași ca la trimitere, același jurnal,
//                verificată ÎNAINTEA PIN-ului). Doar POST cu corp JSON (PIN-ul nu stă în URL); GET = „reîncarcă pagina” (410).
//                Ordinea: formă → utilaj (există, activ) → limita → rezervarea încercării în jurnal → PIN → bonuri.
//                r2b (jak r2 P1): încercarea se numără ÎNAINTEA verificării PIN-ului (_shared/qrPinLimita.ts, aceeași cu trimiterea);
//                fără rezervare scrisă nu se verifică PIN-ul (503) → niciun răspuns care depinde de PIN fără încercare numărată.
//                Erorile de citire = 503 / 500, nu listă goală.
// 09.12.2026 v3 (F05, audit edge): răspuns MINIM — lista pe șantier nu mai conține codurile bonurilor și nici numele celui care l-a creat
//                (pagina leagă alimentarea prin id-ul bonului, iar codul se introduce doar manual, de cine îl are); căutarea după cod
//                întoarce doar ce afișează pagina, fără creator; „azi” = ziua din România (nu UTC). Eroarea de citire = 500, nu listă goală.
// 07.06.2026 v2: + query by site_id (bonuri active azi pe santier, fara cod)
// 28.05.2026 v1: verificare cod bon

import { createClient } from "jsr:@supabase/supabase-js@2";
import { elibereazaRezervarePin, FEREASTRA_PIN_MIN, ipDin, limitaEsecuriPin, rezervaIncercarePin } from "../_shared/qrPinLimita.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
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

const MESAJ_INDISPONIBIL = "Verificarea nu a mers. Încearcă din nou peste un minut.";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  // pagina veche (GET cu site_id / cod în URL): fără bonuri, doar îndemnul de a reîncărca pagina
  if (req.method !== "POST") return json({ error: "Pagina e veche — reîncarcă pagina și încearcă din nou.", cod: "PAGINA_VECHE" }, 410);

  // deno-lint-ignore no-explicit-any
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Cerere invalidă" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Cerere invalidă" }, 400);

  // ─── forma: utilajul, PIN-ul și EXACT unul dintre șantier / cod ───
  const { active_id, pin, site_id, cod } = body;
  if (!Number.isSafeInteger(active_id) || active_id <= 0) return json({ error: "Utilaj invalid" }, 400);
  if (typeof pin !== "string" || !/^\d{4,6}$/.test(pin)) return json({ error: "PIN invalid (4-6 cifre)" }, 400);
  const areSite = site_id !== undefined && site_id !== null;
  const areCod = cod !== undefined && cod !== null;
  if (areSite === areCod) return json({ error: "Parametru lipsă: cod sau site_id" }, 400);
  if (areSite && !(Number.isSafeInteger(site_id) && site_id > 0 && site_id <= 999999999)) return json({ error: "site_id invalid" }, 400);
  if (areCod && !(typeof cod === "string" && /^\d{3,6}$/.test(cod))) return json({ error: "Cod invalid" }, 400);

  const ip = ipDin(req);
  const ua = req.headers.get("user-agent") || null;

  // ─── utilajul: există și e activ (ca la trimitere); eroarea de citire ≠ „inexistent” ───
  const { data: utilaj, error: utilajErr } = await supabase
    .from("logistica_active").select("id, deep_sleep, vandut, non_motor").eq("id", active_id).maybeSingle();
  if (utilajErr) return json({ error: MESAJ_INDISPONIBIL, cod: "INDISPONIBIL" }, 503);
  if (!utilaj) return json({ error: "Utilaj inexistent" }, 404);
  if (utilaj.vandut || utilaj.deep_sleep || utilaj.non_motor) return json({ error: "Utilajul nu mai e activ - contactează biroul" }, 403);

  // ─── limita pe PIN-uri greșite, ÎNAINTEA PIN-ului (bugetul comun cu trimiterea) ───
  const lp = await limitaEsecuriPin(supabase, active_id, ip);
  if (lp.eroare) return json({ error: MESAJ_INDISPONIBIL, cod: "LIMITA_INDISPONIBILA" }, 503);
  if (!lp.ok) return json({ error: `Prea multe PIN-uri greșite. Așteaptă ${FEREASTRA_PIN_MIN} minute sau contactează biroul.`, cod: "PIN_BLOCAT" }, 429);

  // ─── încercarea se numără ÎNAINTEA verificării PIN-ului (rezervare); fără rezervare, PIN-ul nu se verifică deloc ───
  const rezervare = await rezervaIncercarePin(supabase, { active_id, ip, ua });
  if (rezervare === null) return json({ error: MESAJ_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);

  // ─── PIN-ul (capabilitatea șoferului) ÎNAINTEA oricărei citiri de bonuri ───
  const { data: soferi, error: pinErr } = await supabase.rpc("fn_qr_lookup_pin", { p_pin: pin });
  // eroarea / forma nevalidă a verificării NU e „PIN greșit”: rezervarea se eliberează (o cădere nu consumă bugetul), 503
  if (pinErr || !Array.isArray(soferi)) {
    await elibereazaRezervarePin(supabase, rezervare, "indisponibil");
    return json({ error: MESAJ_INDISPONIBIL, cod: "PIN_INDISPONIBIL" }, 503);
  }
  // PIN greșit: rândul rezervat rămâne numărat
  if (soferi.length === 0) return json({ error: "PIN invalid sau inactiv" }, 401);
  // PIN bun: rezervarea nu mai e o încercare greșită (dacă eliberarea pică, rămâne numărată — conservator)
  await elibereazaRezervarePin(supabase, rezervare, "ok");

  // ─── MODE 1: bonurile deschise azi pe șantier, fără coduri ───
  if (areSite) {
    const { data: bonuri, error } = await supabase
      .from("v_bonuri_comune_status")
      // select("*") ca în v2: definiția vederii nu e în repo (coloanele nu se ghicesc); răspunsul e proiectat în bonPublic
      .select("*")
      .eq("status", "deschis")
      .eq("data_bon", aziRomania())
      .eq("site_id", site_id)
      .order("creat_la", { ascending: false });
    if (error) return json({ error: "Bonurile nu au putut fi citite. Încearcă din nou." }, 500);
    return json({ success: true, bonuri: (bonuri || []).map(bonPublic) }, 200);
  }

  // ─── MODE 2: după cod — codul se întoarce doar pentru că l-a trimis el ───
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
