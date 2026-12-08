// deno test --node-modules-dir=none supabase/functions/qr-alimentare-submit/handler_test.ts
// Handler-ul real (handler.ts) cu o bază falsă: ramura „rezervor șantier” (v11) trece DOAR prin RPC-ul fn_qr_alimentare_oscar (nicio alegere a
// rezervorului în edge, niciun INSERT direct), cere cheia cererii + șantierul, refuzurile RPC-ului devin 4xx clare, eroarea necunoscută = 5xx cu
// „apasă din nou” (aceeași cheie), poza pompei pe calea derivată din cheie; Rompetrol / Alte stații / bonul comun / PIN-ul: neschimbate.
// Valorile așteptate sunt scrise de mână (L25), nu calculate din handler.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { handler, mesajRefuzOscar } from "./handler.ts";

type Op = { tabel: string; tip: string; date?: unknown; filtre: Array<[string, string, unknown]> };
type Config = {
  utilaj?: Record<string, unknown> | null;
  sofer?: Record<string, unknown> | null;
  rateCount?: number;
  rpcOscar?: (args: Record<string, unknown>) => { data: unknown; error: unknown };
  upload?: (cale: string) => { error: unknown };
  cerereSalvata?: boolean;
  cautareEroare?: boolean;
  utilajEroare?: boolean;
  pinEroare?: boolean;
  rpcTronsoane?: (args: Record<string, unknown>) => { data: unknown; error: unknown };
  insertAlimEroare?: { code: string; message: string };
  insertAlimEroareDoarPrimul?: boolean;
};
const UTILAJ = { id: 101, marca: "MARCA_T", model: "EXCAVATOR_T", nr_inmatriculare: null, cod_intern: "UT_T_101", deep_sleep: false, vandut: false, non_motor: false };
const AUTO = { ...UTILAJ, id: 102, model: "AUTO_T", nr_inmatriculare: "XX00AAA" };
const SOFER = { employee_id: 500, nume: "SOFER_T UNU" };
const K = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
const POZA = "data:image/jpeg;base64," + btoa("poza-pompa-test");

function bazaFalsa(cfg: Config = {}) {
  const ops: Op[] = [];
  const rpcuri: Array<{ nume: string; args: Record<string, unknown> }> = [];
  const uploaduri: string[] = [];
  let idAlim = 900;
  let inserturiFacute = 0;
  // deno-lint-ignore no-explicit-any
  const rezultat = (op: Op, mod: "multi" | "single" | "maybe"): any => {
    if (op.tabel === "logistica_qr_submit_log" && op.tip === "select") return { count: cfg.rateCount ?? 0, data: null, error: null };
    if (op.tabel === "logistica_qr_submit_log" && op.tip === "insert") return { data: null, error: null };
    if (op.tabel === "logistica_active") {
      return cfg.utilajEroare ? { data: null, error: { code: "57014", message: "timeout" } } : { data: cfg.utilaj === undefined ? UTILAJ : cfg.utilaj, error: null };
    }
    if (op.tabel === "logistica_alimentari" && op.tip === "insert") {
      const primul = !inserturiFacute++;
      return cfg.insertAlimEroare && (primul || !cfg.insertAlimEroareDoarPrimul) ? { data: null, error: cfg.insertAlimEroare } : { data: { id: ++idAlim }, error: null };
    }
    if (op.tabel === "logistica_alimentari" && op.tip === "select") {
      return cfg.cautareEroare ? { data: null, error: { code: "57014", message: "timeout" } } : { data: cfg.cerereSalvata ? { id: 4242 } : null, error: null };
    }
    if (op.tabel === "logistica_bonuri_comune" && op.tip === "insert") return { data: { id: 77 }, error: null };
    if (op.tabel === "logistica_bonuri_comune" && op.tip === "select") return { data: null, error: null };
    if (op.tabel === "v_bonuri_comune_status") return { data: { id: 77, litri_ramasi: 400, total_litri_bon: 500, nr_utilaje: 1 }, error: null };
    return { data: mod === "multi" ? [] : null, error: null };
  };
  const from = (tabel: string) => {
    const op: Op = { tabel, tip: "select", filtre: [] };
    ops.push(op);
    // deno-lint-ignore no-explicit-any
    const b: any = {
      select: () => b, eq: (c: string, v: unknown) => { op.filtre.push(["eq", c, v]); return b; },
      gte: (c: string, v: unknown) => { op.filtre.push(["gte", c, v]); return b; }, gt: () => b, not: () => b, is: (c: string, v: unknown) => { op.filtre.push(["is", c, v]); return b; }, order: () => b, limit: () => b,
      insert: (d: unknown) => { op.tip = "insert"; op.date = d; return b; },
      update: (d: unknown) => { op.tip = "update"; op.date = d; return b; },
      maybeSingle: () => Promise.resolve(rezultat(op, "maybe")), single: () => Promise.resolve(rezultat(op, "single")),
      then: (ok: (v: unknown) => unknown, er?: (e: unknown) => unknown) => Promise.resolve(rezultat(op, "multi")).then(ok, er),
    };
    return b;
  };
  const supabase = {
    from,
    rpc: (nume: string, args: Record<string, unknown>) => {
      rpcuri.push({ nume, args });
      if (nume === "fn_qr_lookup_pin") {
        if (cfg.pinEroare) return Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } });
        return Promise.resolve({ data: cfg.sofer === null ? [] : [cfg.sofer ?? SOFER], error: null });
      }
      if (nume === "fn_tronsoane_santier") {
        // ca PostgREST: filtrele .eq() se aplică pe rândurile funcției (rezultatul se calculează la await)
        const filtre: Array<[string, unknown]> = [];
        // deno-lint-ignore no-explicit-any
        const b: any = {
          eq: (c: string, v: unknown) => { filtre.push([c, v]); return b; },
          then: (ok: (v: unknown) => unknown, er?: (e: unknown) => unknown) => {
            const r = (cfg.rpcTronsoane ?? (() => ({ data: [{ site_id: 4, tronson_id: 1001, cod: "T1", denumire: null, ordine: 1 },
              { site_id: 4, tronson_id: 1002, cod: "T2", denumire: null, ordine: 2 }], error: null })))(args);
            // deno-lint-ignore no-explicit-any
            const data = Array.isArray(r.data) ? (r.data as any[]).filter((x) => filtre.every(([c, v]) => x?.[c] === v)) : r.data;
            rpcuri[rpcuri.length - 1] = { nume, args: { ...args, filtre } };
            return Promise.resolve({ data, error: r.error }).then(ok, er);
          },
        };
        return b;
      }
      if (nume === "fn_qr_alimentare_oscar") return Promise.resolve((cfg.rpcOscar ?? (() => ({ data: { ok: true, deja: false, alimentare_id: 4242, rezervor_id: 1, statie: "REZ_T_1 (vrac propriu)", data_alimentare: "2026-12-07" }, error: null })))(args));
      return Promise.resolve({ data: null, error: { code: "PGRST202", message: "lipsa" } });
    },
    storage: { from: (_b: string) => ({ upload: (cale: string) => { uploaduri.push(cale); return Promise.resolve((cfg.upload ?? (() => ({ error: null })))(cale)); } }) },
  };
  return { supabase, ops, rpcuri, uploaduri };
}
const cerere = (corp: Record<string, unknown>) => new Request("http://local/qr-alimentare-submit", {
  method: "POST", headers: { "content-type": "application/json", "user-agent": "UA_T", "x-forwarded-for": "10.0.0.1" }, body: JSON.stringify(corp),
});
const oscar = (extra: Record<string, unknown> = {}) => ({
  active_id: 101, pin: "1234", qr_sursa: "oscar", cantitate_litri: 100, site_id: 4, bon_mode: "individual", qr_cerere_id: K,
  ore_la_alimentare: 1234, km_la_alimentare: null, geo_lat: 44.9, geo_lng: 26.0, ...extra,
});
async function trimite(corp: Record<string, unknown>, cfg: Config = {}) {
  const f = bazaFalsa(cfg);
  const res = await handler(cerere(corp), () => ({ supabase: f.supabase }));
  return { ...f, status: res.status, corp: await res.json() };
}
const inserturiAlim = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_alimentari" && o.tip === "insert");
const jurnal = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_qr_submit_log" && o.tip === "insert").map(o => o.date as Record<string, unknown>);

Deno.test("rezervor: pagina veche (fără cheie) merge ca înainte — serverul pune o cheie nouă pe trimitere (tranziția), fără căutarea cererii", async () => {
  const r1 = await trimite(oscar({ qr_cerere_id: undefined }));
  const r2 = await trimite(oscar({ qr_cerere_id: undefined }));
  assertEquals([r1.status, r2.status], [200, 200]);
  const k1 = r1.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_cerere as string;
  const k2 = r2.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_cerere as string;
  assertMatch(k1, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert(k1 !== k2, "două trimiteri ale paginii vechi = două chei");
  assertEquals(r1.ops.some(o => o.tabel === "logistica_alimentari" && o.tip === "select"), false);
});

Deno.test("rezervor: cheie invalidă / șantier lipsă = 400 „reîncarcă”, nimic citit / scris / urcat", async () => {
  for (const corp of [oscar({ qr_cerere_id: "nu-e-uuid" }), oscar({ qr_cerere_id: 5 }), oscar({ site_id: null }), oscar({ site_id: "4" })]) {
    const r = await trimite(corp);
    assertEquals(r.status, 400);
    assertMatch(r.corp.error, /reîncarcă pagina/);
    assertEquals(r.rpcuri.length, 0);
    assertEquals(r.uploaduri.length, 0);
    assertEquals(inserturiAlim(r.ops).length, 0);
    assertEquals(r.ops.some(o => o.tabel === "logistica_active"), false);
  }
});

Deno.test("rezervor: trimiterea trece DOAR prin RPC, cu argumentele exacte; fără alegere de rezervor în edge, fără INSERT direct", async () => {
  const r = await trimite(oscar());
  assertEquals(r.status, 200);
  assertEquals(r.corp.success, true);
  assertEquals(r.corp.alimentare_id, 4242);
  assertEquals(r.corp.deja, false);
  assertEquals(r.corp.status, "matched_oscar");
  assertEquals(r.corp.message, "✅ Alimentare 100L din REZ_T_1 (vrac propriu). Mulțumim, SOFER_T UNU!");
  const apel = r.rpcuri.filter(x => x.nume === "fn_qr_alimentare_oscar");
  assertEquals(apel.length, 1);
  assertEquals(apel[0].args, {
    p_cerere: K, p_active_id: 101, p_site_id: 4, p_cantitate: 100, p_sofer_id: 500, p_ore: 1234, p_km: null, p_geo_lat: 44.9, p_geo_lng: 26.0,
    p_foto_pompa: null, p_user_agent: "UA_T", p_observatii: "[QR] Șofer: SOFER_T UNU",
  });
  assertEquals(inserturiAlim(r.ops).length, 0);
  assertEquals(r.ops.some(o => o.tabel === "logistica_rezervoare"), false);
  // ordinea: PIN înaintea RPC-ului
  assertEquals(r.rpcuri.map(x => x.nume), ["fn_qr_lookup_pin", "fn_qr_alimentare_oscar"]);
  const j = jurnal(r.ops);
  assertEquals(j.length, 1);
  assertEquals([j[0].rezultat, j[0].alimentare_id, j[0].qr_sursa, j[0].error_msg], ["success", 4242, "oscar", null]);
});

Deno.test("rezervor: retrimiterea aceleiași cereri = {deja: true}, mesaj „nu s-a dublat”", async () => {
  const r = await trimite(oscar(), { rpcOscar: () => ({ data: { ok: true, deja: true, alimentare_id: 4242, rezervor_id: 1, statie: "REZ_T_1 (vrac propriu)" }, error: null }) });
  assertEquals(r.status, 200);
  assertEquals(r.corp.deja, true);
  assertEquals(r.corp.message, "✅ Alimentarea era deja înregistrată (nu s-a dublat): 100L din REZ_T_1 (vrac propriu).");
  assertEquals(jurnal(r.ops)[0].error_msg, "deja inregistrata (aceeasi cerere)");
});

Deno.test("rezervor: refuzurile RPC-ului = 4xx cu mesaj clar, jurnal „error”, nimic scris în edge", async () => {
  const cazuri: Array<[Record<string, unknown>, number, RegExp]> = [
    [{ ok: false, cod: "FARA_REZERVOR" }, 409, /nu are rezervor Gazpet legat/],
    [{ ok: false, cod: "MAI_MULTE_REZERVOARE", numar: 2 }, 409, /are 2 rezervoare active/],
    [{ ok: false, cod: "REZERVOR_SCHIMBAT" }, 409, /tocmai s-a schimbat/],
    [{ ok: false, cod: "STOC_INSUFICIENT", rezervor: "REZ_T_2", stoc: 50 }, 409, /^Stoc insuficient în REZ_T_2 \(50 L\)/],
    [{ ok: false, cod: "SANTIER_INACTIV" }, 400, /e închis/],
    [{ ok: false, cod: "UTILAJ_INVALID" }, 404, /Utilaj inexistent/],
    [{ ok: false, cod: "FOTO_INVALIDA" }, 400, /Poza pompei nu e validă/],
    [{ ok: false, cod: "SANTIER_INVALID" }, 400, /Șantier invalid/],
    [{ ok: false, cod: "CANTITATE_INVALIDA" }, 400, /cel mult 2 zecimale/],
    [{ ok: false, cod: "CITIRE_BORD_LIPSA" }, 400, /orele sau km/],
    [{ ok: false, cod: "CITIRE_BORD_INVALIDA" }, 400, /nu sunt valide/],
    [{ ok: false, cod: "CERERE_ALTA", alimentare_id: 4242 }, 409, /deja înregistrată cu alte date/],
  ];
  for (const [rasp, status, re] of cazuri) {
    const r = await trimite(oscar(), { rpcOscar: () => ({ data: rasp, error: null }) });
    assertEquals(r.status, status, String(rasp.cod));
    assertMatch(r.corp.error, re);
    assertEquals(r.corp.cod, rasp.cod);
    assertEquals(r.corp.necunoscut, undefined);
    assertEquals(inserturiAlim(r.ops).length, 0);
    const j = jurnal(r.ops);
    assertEquals([j.length, j[0].rezultat, j[0].error_msg], [1, "error", `oscar: ${rasp.cod}`]);
  }
});

Deno.test("rezervor: RPC lipsă (migrarea neaplicată) = 503 sigur; eroare / răspuns necunoscut = 500 „apasă din nou” (L05)", async () => {
  const lipsa = await trimite(oscar(), { rpcOscar: () => ({ data: null, error: { code: "PGRST202", message: "x" } }) });
  assertEquals(lipsa.status, 503);
  assertMatch(lipsa.corp.error, /nu e disponibilă încă/);
  for (const cfg of [{ data: null, error: { code: "57014", message: "timeout" } }, { data: null, error: { message: "fetch failed" } },
    { data: null, error: null }, { data: { ok: false, cod: "ALTCEVA" }, error: null }]) {
    const r = await trimite(oscar(), { rpcOscar: () => cfg });
    assertEquals(r.status, 500);
    assertEquals(r.corp.necunoscut, true);
    assertMatch(r.corp.error, /Nu știm dacă alimentarea s-a salvat\. Apasă din nou «Trimite» — nu se dublează\./);
  }
});

// sha256 al octeților pozelor de test, calculat separat (node:crypto), nu din handler (L25)
const SHA_POZA = "cd6553eea2803fcdc050204f8e377a077fd990bf875f973df394d7d70529465d";   // "poza-pompa-test"
const SHA_PNG = "8f8cbb7dcf46e0bc7d53265749a6c17d116093a6ba95e442764060c76fd4a86c";    // "png"
const SHA_ALTA = "524f17f0d058073f42015345bd5a7fe522b21d1bc74fb47c07f924c80679f160";   // "alta-poza"

Deno.test("rezervor: poza pompei pe calea cheie + sha256 al conținutului; fișierul existent se refolosește; eroarea = 503, RPC nechemat", async () => {
  const r = await trimite(oscar({ foto_pompa_base64: POZA }));
  assertEquals(r.uploaduri, [`101/oscar_${K}_${SHA_POZA}.jpg`]);
  assertEquals(r.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_foto_pompa, `101/oscar_${K}_${SHA_POZA}.jpg`);
  const dup = await trimite(oscar({ foto_pompa_base64: POZA, qr_cerere_id: K.toUpperCase() }), { upload: () => ({ error: { statusCode: "409", message: "The resource already exists" } }) });
  assertEquals(dup.status, 200);
  assertEquals(dup.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_foto_pompa, `101/oscar_${K}_${SHA_POZA}.jpg`);
  // aceeași cheie, ALTĂ poză (același format) → altă cale → RPC-ul o compară cu rândul salvat (CERERE_ALTA), nu „același fișier”
  const alta = await trimite(oscar({ foto_pompa_base64: "data:image/jpeg;base64," + btoa("alta-poza") }), { upload: () => ({ error: { statusCode: "409", message: "The resource already exists" } }) });
  assertEquals(alta.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_foto_pompa, `101/oscar_${K}_${SHA_ALTA}.jpg`);
  const png = await trimite(oscar({ foto_pompa_base64: "data:image/png;base64," + btoa("png") }));
  assertEquals(png.uploaduri, [`101/oscar_${K}_${SHA_PNG}.png`]);
  const err = await trimite(oscar({ foto_pompa_base64: POZA }), { upload: () => ({ error: { statusCode: "500", message: "storage down" } }) });
  assertEquals(err.status, 503);
  assertMatch(err.corp.error, /nu s-a putut urca/);
  assertEquals(err.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
  const inv = await trimite(oscar({ foto_pompa_base64: "data:image/jpeg;base64,@@@" }));
  assertEquals(inv.status, 400);
  assertEquals(inv.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
});

Deno.test("rezervor: cererea DEJA salvată se reconciliază peste limita pe oră și fără Storage; cererea nouă rămâne la 429", async () => {
  const salvata = await trimite(oscar({ foto_pompa_base64: POZA }), {
    rateCount: 5, cerereSalvata: true, upload: () => ({ error: { statusCode: "500", message: "storage down" } }),
    rpcOscar: () => ({ data: { ok: true, deja: true, alimentare_id: 4242, statie: "REZ_T_1 (vrac propriu)" }, error: null }),
  });
  assertEquals(salvata.status, 200);
  assertEquals(salvata.corp.deja, true);
  assertEquals(salvata.uploaduri.length, 0);
  assertEquals(salvata.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args.p_foto_pompa, `101/oscar_${K}_${SHA_POZA}.jpg`);
  assertEquals(salvata.ops.some(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select"), false);
  const cautare = salvata.ops.find(o => o.tabel === "logistica_alimentari" && o.tip === "select");
  assertEquals(cautare?.filtre, [["eq", "qr_cerere_id", K]]);
  const noua = await trimite(oscar(), { rateCount: 5, cerereSalvata: false });
  assertEquals(noua.status, 429);
  assertEquals(noua.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
});

Deno.test("r3: căutarea cererii picată = necunoscut (503), nu „nesalvată”: fără 429, fără RPC, fără poză", async () => {
  const r = await trimite(oscar({ foto_pompa_base64: POZA }), { rateCount: 5, cautareEroare: true });
  assertEquals(r.status, 503);
  assertEquals(r.corp.necunoscut, true);
  assertMatch(r.corp.error, /Apasă din nou «Trimite» — nu se dublează/);
  assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
  assertEquals(r.uploaduri.length, 0);
  assertEquals(r.ops.some(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select"), false);
});

Deno.test("r4: eroarea la citirea utilajului / la verificarea PIN-ului = necunoscut (503) la rezervor cu cheia paginii; celelalte căi ca înainte", async () => {
  for (const cfg of [{ utilajEroare: true, cerereSalvata: true }, { pinEroare: true, cerereSalvata: true }]) {
    const r = await trimite(oscar(), cfg);
    assertEquals(r.status, 503);
    assertEquals(r.corp.necunoscut, true);
    assertMatch(r.corp.error, /nu se dublează/);
    assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
    assertEquals(inserturiAlim(r.ops).length, 0);
  }
  // utilajul chiar inexistent (fără eroare) rămâne 404; PIN-ul chiar greșit rămâne 401
  assertEquals((await trimite(oscar(), { utilaj: null })).status, 404);
  assertEquals((await trimite(oscar(), { sofer: null })).status, 401);
  // Rompetrol și pagina veche: comportamentul de dinainte (404 / 401)
  const rp = { active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 };
  assertEquals((await trimite(rp, { utilajEroare: true })).status, 404);
  assertEquals((await trimite(rp, { pinEroare: true })).status, 401);
  assertEquals((await trimite(oscar({ qr_cerere_id: undefined }), { pinEroare: true })).status, 401);
});

Deno.test("r3: utilaj scos din uz — cererea deja salvată se reconciliază (după PIN); cererea nouă = 403; celelalte surse = 403 ca înainte", async () => {
  const inactiv = { ...UTILAJ, deep_sleep: true };
  const deja = () => ({ data: { ok: true, deja: true, alimentare_id: 4242, statie: "REZ_T_1 (vrac propriu)" }, error: null });
  const salvata = await trimite(oscar(), { utilaj: inactiv, cerereSalvata: true, rpcOscar: deja });
  assertEquals(salvata.status, 200);
  assertEquals(salvata.corp.deja, true);
  assertEquals(salvata.rpcuri.map(x => x.nume), ["fn_qr_lookup_pin", "fn_qr_alimentare_oscar"]);
  const noua = await trimite(oscar(), { utilaj: inactiv, cerereSalvata: false });
  assertEquals(noua.status, 403);
  assertEquals(noua.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
  const pinGresit = await trimite(oscar(), { utilaj: inactiv, cerereSalvata: true, sofer: null });
  assertEquals(pinGresit.status, 401);
  const rp = await trimite({ active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 }, { utilaj: inactiv });
  assertEquals(rp.status, 403);
  assertEquals(rp.rpcuri.length, 0);   // înaintea PIN-ului, ca înainte
});

Deno.test("r3: pagina veche (fără cheie) — rezultatul necunoscut NU promite retrimitere sigură", async () => {
  for (const cfg of [{ data: null, error: { code: "57014", message: "timeout" } }, { data: { ok: false, cod: "ALTCEVA" }, error: null }]) {
    const r = await trimite(oscar({ qr_cerere_id: undefined }), { rpcOscar: () => cfg });
    assertEquals(r.status, 500);
    assertEquals(r.corp.necunoscut, undefined);
    assertMatch(r.corp.error, /Întreabă biroul înainte să trimiți din nou/);
    assert(!/nu se dublează/.test(r.corp.error));
  }
});

Deno.test("limita pe oră numără doar succesele obișnuite (fără reconcilierile „deja”), pe toate sursele", async () => {
  for (const corp of [oscar(), { active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 }]) {
    const r = await trimite(corp);
    const lim = r.ops.find(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select");
    assertEquals(lim?.filtre.map(f => `${f[0]}:${f[1]}`), ["eq:active_id", "eq:pin_provided", "eq:rezultat", "gte:created_at", "is:error_msg"]);
    assertEquals(lim?.filtre[4][2], null);
  }
});

Deno.test("rezervor: poarta neschimbată — PIN greșit / utilaj inactiv / prea multe trimiteri opresc ÎNAINTEA RPC-ului și a pozei", async () => {
  const pin = await trimite(oscar({ foto_pompa_base64: POZA }), { sofer: null });
  assertEquals(pin.status, 401);
  const inactiv = await trimite(oscar(), { utilaj: { ...UTILAJ, deep_sleep: true } });
  assertEquals(inactiv.status, 403);
  const rl = await trimite(oscar(), { rateCount: 5 });
  assertEquals(rl.status, 429);
  for (const r of [pin, inactiv, rl]) {
    assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
    assertEquals(r.uploaduri.length, 0);
  }
  const bon = await trimite(oscar({ bon_mode: "creeaza_bon", total_litri_bon: 500 }));
  assertEquals(bon.status, 400);
  assertMatch(bon.corp.error, /Bon comun doar pentru Rompetrol/);
});

Deno.test("rezervor: protecția ore↔km se aplică înaintea RPC-ului (mașina cu kilometrajul scris la ore)", async () => {
  const r = await trimite(oscar({ active_id: 102, ore_la_alimentare: 150000, km_la_alimentare: null }), { utilaj: AUTO });
  const a = r.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args;
  assertEquals([a?.p_ore, a?.p_km], [null, 150000]);
});

Deno.test("Rompetrol / Alte stații / bon comun: aceleași scrieri ca înainte, fără RPC-ul de rezervor", async () => {
  const rp = await trimite({ active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 });
  assertEquals(rp.status, 200);
  const ins = inserturiAlim(rp.ops)[0].date as Record<string, unknown>;
  assertEquals([ins.statie_combustibil, ins.qr_status, ins.qr_sursa, ins.site_id, ins.sursa_alocare_santier, ins.ore_la_alimentare, ins.rezervor_id],
    ["Rompetrol (pending QR match)", "pending_match", "rompetrol", 4, "qr", 1300, undefined]);
  assertEquals(rp.corp.message, "✅ Alimentare 50L Rompetrol (CARD GAZPET) înregistrată.");
  assertEquals(rp.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);

  const bz = await trimite({ active_id: 101, pin: "1234", qr_sursa: "benzinarie", cantitate_litri: 30, site_id: 4, ore_la_alimentare: 1301, foto_base64: POZA, foto_pompa_base64: POZA });
  const insB = inserturiAlim(bz.ops)[0].date as Record<string, unknown>;
  assertEquals([insB.statie_combustibil, insB.qr_status], ["Alte Stații (pending review birou)", "review_birou"]);
  assertEquals(bz.uploaduri.length, 2);
  assert(bz.uploaduri.every(c => /^101\/\d+_(bon|pompa)_[a-z0-9]+\.jpg$/.test(c)), bz.uploaduri.join(","));
  assertEquals([typeof insB.qr_foto_path, typeof insB.qr_foto_pompa_path], ["string", "string"]);

  const bc = await trimite({ active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 100, site_id: 4, ore_la_alimentare: 1302, bon_mode: "creeaza_bon", total_litri_bon: 500 });
  assertEquals(bc.status, 200);
  assertEquals(bc.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), true);
  assertEquals((inserturiAlim(bc.ops)[0].date as Record<string, unknown>).bon_comun_id, 77);
  assertMatch(bc.corp.message, /^✅ Bon comun creat! COD: \d{4}\. Alimentare 100L înregistrată\. 400L rămași din 500L \(1 utilaje\)\.$/);
});

Deno.test("mesajRefuzOscar: un cod necunoscut = 500 (necunoscut), nu un refuz sigur", () => {
  assertEquals(mesajRefuzOscar({ cod: "XYZ" }).status, 500);
  assertEquals(mesajRefuzOscar({}).status, 500);
});

// ── Tronsonul (v12, 08.12.2026; migrarea 20270213a) ──
const rpTr = (extra: Record<string, unknown> = {}) => ({ active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300, ...extra });

Deno.test("tronson: forma invalidă = 400 TRONSON_INVALID, nimic citit din BD, nimic scris", async () => {
  for (const extra of [{ tronson_id: "1001" }, { tronson_id: 0 }, { tronson_id: -3 }, { tronson_id: 1.5 }, { tronson_nu_stiu: "da" },
    { tronson_id: 1001, tronson_nu_stiu: true }]) {
    for (const corp of [oscar(extra), rpTr(extra)]) {
      const r = await trimite(corp);
      assertEquals([r.status, r.corp.cod], [400, "TRONSON_INVALID"], JSON.stringify(extra));
      assertEquals(r.rpcuri.length, 0);
      assertEquals(inserturiAlim(r.ops).length, 0);
      assertEquals(r.ops.some(o => o.tabel === "logistica_bonuri_comune"), false);
    }
  }
});

Deno.test("tronson: rezervor șantier — tronsonul / „nu știu” merg la RPC; fără tronson, argumentele sunt cele de dinainte", async () => {
  const a = await trimite(oscar({ tronson_id: 1002 }));
  assertEquals(a.status, 200);
  const argsA = a.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args ?? {};
  assertEquals([argsA.p_tronson_id, argsA.p_tronson_nu_stiu], [1002, false]);
  const b = await trimite(oscar({ tronson_nu_stiu: true }));
  const argsB = b.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args ?? {};
  assertEquals([argsB.p_tronson_id, argsB.p_tronson_nu_stiu], [null, true]);
  for (const extra of [{}, { tronson_id: null, tronson_nu_stiu: false }]) {
    const c = await trimite(oscar(extra));
    const argsC = c.rpcuri.find(x => x.nume === "fn_qr_alimentare_oscar")?.args ?? {};
    assertEquals(["p_tronson_id" in argsC, "p_tronson_nu_stiu" in argsC], [false, false]);
  }
  // rezervorul nu verifică lista în edge: RPC-ul o face atomic (o singură scriere)
  assertEquals(a.rpcuri.some(x => x.nume === "fn_tronsoane_santier"), false);
});

Deno.test("tronson: rezervor șantier — refuzul RPC-ului TRONSON_INVALID = 409 sigur, nu „necunoscut”", async () => {
  const r = await trimite(oscar({ tronson_id: 1005 }), { rpcOscar: () => ({ data: { ok: false, cod: "TRONSON_INVALID" }, error: null }) });
  assertEquals([r.status, r.corp.cod, r.corp.necunoscut], [409, "TRONSON_INVALID", undefined]);
  assertMatch(r.corp.error, /nimic înregistrat/);
  assertEquals(mesajRefuzOscar({ cod: "TRONSON_INVALID" }).status, 409);
});

Deno.test("tronson: Rompetrol — tronsonul din listă e scris; „nu știu” scris; fără tronson = INSERT-ul de dinainte (fără coloane noi)", async () => {
  const a = await trimite(rpTr({ tronson_id: 1001 }));
  assertEquals(a.status, 200);
  const insA = inserturiAlim(a.ops)[0].date as Record<string, unknown>;
  assertEquals([insA.tronson_id, insA.tronson_nu_stiu], [1001, false]);
  // r2: interogarea EXACTĂ pe tronson + șantier, nu lista întreagă
  assertEquals(a.rpcuri.find(x => x.nume === "fn_tronsoane_santier")?.args, { p_site_id: 4, filtre: [["tronson_id", 1001], ["site_id", 4]] });
  const b = await trimite(rpTr({ tronson_nu_stiu: true }));
  const insB = inserturiAlim(b.ops)[0].date as Record<string, unknown>;
  assertEquals([insB.tronson_id, insB.tronson_nu_stiu], [null, true]);
  assertEquals(b.rpcuri.some(x => x.nume === "fn_tronsoane_santier"), false);
  const c = await trimite(rpTr());
  const insC = inserturiAlim(c.ops)[0].date as Record<string, unknown>;
  assertEquals(["tronson_id" in insC, "tronson_nu_stiu" in insC], [false, false]);
});

Deno.test("tronson: Rompetrol — tronson străin / fără șantier / listă picată = refuz ÎNAINTEA bonului comun și a pozelor", async () => {
  const bon = { bon_mode: "creeaza_bon", total_litri_bon: 500, foto_base64: POZA, foto_pompa_base64: POZA };
  const cazuri: Array<[Record<string, unknown>, Config, number]> = [
    [rpTr({ tronson_id: 1005, ...bon }), {}, 409],                       // nu e în lista șantierului 4
    [rpTr({ tronson_id: 1001, site_id: 6, ...bon }), {}, 409],           // lista întoarsă e a altui șantier
    [rpTr({ tronson_id: 1001, site_id: null, ...bon }), {}, 409],        // fără șantier
    [rpTr({ tronson_id: 1001, ...bon }), { rpcTronsoane: () => ({ data: null, error: { code: "57014", message: "timeout" } }) }, 503],
    [rpTr({ tronson_id: 1001, ...bon }), { rpcTronsoane: () => ({ data: { nu: "lista" }, error: null }) }, 503],
    // r2: mai multe rânduri pe aceeași pereche = răspuns în afara contractului → verificare incompletă (503), nu „valid” / „invalid”
    [rpTr({ tronson_id: 1001, ...bon }), { rpcTronsoane: () => ({ data: [{ site_id: 4, tronson_id: 1001 }, { site_id: 4, tronson_id: 1001 }], error: null }) }, 503],
  ];
  for (const [corp, cfg, status] of cazuri) {
    const r = await trimite(corp, cfg);
    assertEquals(r.status, status, JSON.stringify(corp));
    assertEquals(r.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), false);
    assertEquals(r.uploaduri.length, 0);
    assertEquals(inserturiAlim(r.ops).length, 0);
    assertMatch(r.corp.error, /nimic înregistrat/);
  }
});

Deno.test("tronson: Rompetrol — garda BD la INSERT (23514 TRONSON_INVALID) = 409 sigur; altă eroare 23514 rămâne eroare de salvare", async () => {
  const r = await trimite(rpTr({ tronson_id: 1001 }), { insertAlimEroare: { code: "23514", message: "TRONSON_INVALID: tronsonul 1001 nu este al proiectului santierului 4" } });
  assertEquals([r.status, r.corp.cod], [409, "TRONSON_INVALID"]);
  const s = await trimite(rpTr({ tronson_id: 1001 }), { insertAlimEroare: { code: "23514", message: "new row violates check constraint check_cantitate_valida" } });
  assertEquals([s.status, s.corp.cod], [500, undefined]);
});

Deno.test("tronson r3: bon comun NOU creat, apoi garda BD refuză tronsonul = alimentarea se scrie FĂRĂ tronson (fără bon orfan, fără alt bon)", async () => {
  const r = await trimite(rpTr({ tronson_id: 1001, bon_mode: "creeaza_bon", total_litri_bon: 500 }),
    { insertAlimEroare: { code: "23514", message: "TRONSON_INVALID: tronsonul 1001 nu este al proiectului santierului 4" }, insertAlimEroareDoarPrimul: true });
  assertEquals([r.status, r.corp.success, r.corp.tronson_necompletat], [200, true, true]);
  assertEquals(r.ops.filter(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert").length, 1);
  const ins = inserturiAlim(r.ops);
  assertEquals(ins.length, 2);   // prima încercare (refuzată de gardă), a doua fără tronson
  const a2 = ins[1].date as Record<string, unknown>;
  assertEquals(["tronson_id" in a2, "tronson_nu_stiu" in a2, a2.bon_comun_id], [false, false, 77]);
  assertMatch(String(a2.observatii), /tronsonul ales nu mai era valid/);
  assertMatch(r.corp.message, /salvată fără tronson/);
  // a doua scriere picată și ea = eroarea de salvare de dinainte (500), nu succes
  const r2 = await trimite(rpTr({ tronson_id: 1001, bon_mode: "creeaza_bon", total_litri_bon: 500 }),
    { insertAlimEroare: { code: "23514", message: "TRONSON_INVALID: x" } });
  assertEquals(r2.status, 500);
  // „leagă de bon” (bon existent): refuzul final rămâne „nimic înregistrat” (trimiterea nu a creat nimic)
  const l = await trimite(rpTr({ tronson_id: 1001, bon_mode: "leaga_bon", bon_comun_id: 77 }),
    { insertAlimEroare: { code: "23514", message: "TRONSON_INVALID: x" } });
  assertEquals(l.status, 409);
  assertMatch(l.corp.error, /nimic înregistrat/);
});
