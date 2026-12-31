// deno test --node-modules-dir=none supabase/functions/qr-alimentare-submit/handler_test.ts
// Handler-ul real (handler.ts) cu o bază falsă: ramura „rezervor șantier” (v11) trece DOAR prin RPC-ul fn_qr_alimentare_oscar (nicio alegere a
// rezervorului în edge, niciun INSERT direct), cere cheia cererii + șantierul, refuzurile RPC-ului devin 4xx clare, eroarea necunoscută = 5xx cu
// „apasă din nou” (aceeași cheie), poza pompei pe calea derivată din cheie; Rompetrol / Alte stații / bonul comun / PIN-ul: neschimbate.
// Valorile așteptate sunt scrise de mână (L25), nu calculate din handler.
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { handler, mesajRefuzOscar } from "./handler.ts";
// Varianta B (owner 08.12.2026): mesajul scris de mână aici (L25), nu importat din handler
const MESAJ_B = "La bon comun nou, tronsonul se completează din Logistică. Trimite fără tronson (nimic nu s-a înregistrat).";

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
  // F04 (09.12.2026): PIN-uri greșite în fereastră (pe utilaj / pe IP) și erorile celor două limite
  esecuriPinUtilaj?: number;
  esecuriPinIp?: number;
  limitaPinEroare?: boolean;
  limitaOraEroare?: boolean;
  // r2 (jak F04 r1): numărători nevalide fără eroare (NaN, null, -1, 1.5) și răspuns nevalid al verificării PIN-ului
  numarPinNevalid?: unknown;
  numarOraNevalid?: unknown;
  pinDateNevalide?: boolean;
  // r3 (jak F05 r2 P1): scrierea rezervării încercării de PIN pică / eliberarea ei pică
  jurnalScriereEroare?: boolean;
  eliberareEroare?: boolean;
  // v13 (29.12.2026): cheia la Rompetrol / Alte stații — rândul cheii la căutare (înaintea INSERT-ului) și la recitirea de după un 23505;
  // recitireEroare = recitirea pică; bonul rândului (cod_bon, căutat după id) și litrii rămași pe bon (închiderea automată)
  randCheie?: Record<string, unknown> | null;
  randCheieDupaInsert?: Record<string, unknown> | null;
  recitireEroare?: boolean;
  bonRand?: Record<string, unknown> | null;
  bonRandEroare?: boolean;
  bonRamasi?: number;
  // r2 (jak #1554 r1 P2): rândul cheii la a n-a citire (0 = căutarea de după PIN, 1 = recitirea înaintea unui refuz / după 23505…; ultima
  // valoare se repetă; "eroare" = citirea pică) — cursa: prima cerere salvează între citirile celei de-a doua. bonInchis = bonul nu mai e
  // „deschis” (căutarea cu status = deschis întoarce nimic), ca după închiderea făcută de prima cerere.
  randCheieSecventa?: Array<Record<string, unknown> | null | "eroare">;
  bonInchis?: boolean;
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
  let idLog = 7000;
  const ordine: string[] = [];   // r3: ordinea rezervării față de verificarea PIN-ului ("rezervare", "rpc:<nume>")
  let inserturiFacute = 0;
  let cautariFacute = 0;
  // deno-lint-ignore no-explicit-any
  const rezultat = (op: Op, mod: "multi" | "single" | "maybe"): any => {
    if (op.tabel === "logistica_qr_submit_log" && op.tip === "select") {
      // F04: numărătoarea PIN-urilor greșite (rezultat = pin_invalid) vs limita pe oră (rezultat = success)
      if (op.filtre.some(f => f[0] === "eq" && f[1] === "rezultat" && f[2] === "pin_invalid")) {
        if (cfg.limitaPinEroare) return { count: null, data: null, error: { code: "57014", message: "timeout" } };
        if ("numarPinNevalid" in cfg) return { count: cfg.numarPinNevalid, data: null, error: null };
        return { count: op.filtre.some(f => f[1] === "ip_address") ? (cfg.esecuriPinIp ?? 0) : (cfg.esecuriPinUtilaj ?? 0), data: null, error: null };
      }
      if (cfg.limitaOraEroare) return { count: null, data: null, error: { code: "57014", message: "timeout" } };
      if ("numarOraNevalid" in cfg) return { count: cfg.numarOraNevalid, data: null, error: null };
      return { count: cfg.rateCount ?? 0, data: null, error: null };
    }
    if (op.tabel === "logistica_qr_submit_log" && op.tip === "insert") {
      // r3: rezervarea (insert … select("id").single()) întoarce id-ul; jurnalScriereEroare = scrierea rezervării pică
      const rezervare = (op.date as Record<string, unknown>)?.error_msg === "no match";
      if (rezervare) ordine.push("rezervare");
      if (rezervare && cfg.jurnalScriereEroare) return { data: null, error: { code: "57014", message: "timeout" } };
      return mod === "single" ? { data: { id: ++idLog }, error: null } : { data: null, error: null };
    }
    if (op.tabel === "logistica_qr_submit_log" && op.tip === "update") {
      return cfg.eliberareEroare ? { data: null, error: { code: "57014", message: "timeout" } } : { data: [{ id: idLog }], error: null };
    }
    if (op.tabel === "logistica_active") {
      return cfg.utilajEroare ? { data: null, error: { code: "57014", message: "timeout" } } : { data: cfg.utilaj === undefined ? UTILAJ : cfg.utilaj, error: null };
    }
    if (op.tabel === "logistica_alimentari" && op.tip === "insert") {
      const primul = !inserturiFacute++;
      return cfg.insertAlimEroare && (primul || !cfg.insertAlimEroareDoarPrimul) ? { data: null, error: cfg.insertAlimEroare } : { data: { id: ++idAlim }, error: null };
    }
    if (op.tabel === "logistica_alimentari" && op.tip === "select") {
      ordine.push("cautare");
      const n = cautariFacute++;
      if (cfg.randCheieSecventa) {
        const v = cfg.randCheieSecventa[Math.min(n, cfg.randCheieSecventa.length - 1)];
        return v === "eroare" ? { data: null, error: { code: "57014", message: "timeout" } } : { data: v, error: null };
      }
      const dupaInsert = inserturiFacute > 0;
      if (dupaInsert && cfg.recitireEroare) return { data: null, error: { code: "57014", message: "timeout" } };
      if (!dupaInsert && cfg.cautareEroare) return { data: null, error: { code: "57014", message: "timeout" } };
      if (dupaInsert && "randCheieDupaInsert" in cfg) return { data: cfg.randCheieDupaInsert, error: null };
      if ("randCheie" in cfg) return { data: cfg.randCheie, error: null };
      return { data: cfg.cerereSalvata ? { id: 4242 } : null, error: null };
    }
    if (op.tabel === "logistica_bonuri_comune" && op.tip === "insert") return { data: { id: 77 }, error: null };
    if (op.tabel === "logistica_bonuri_comune" && op.tip === "select") {
      // v13: bonul rândului, căutat după id (codul lui); căutarea după cod_bon (genCodBon) = „cod liber”, ca înainte
      if (op.filtre.some(f => f[1] === "id")) return cfg.bonRandEroare ? { data: null, error: { code: "57014", message: "timeout" } } : { data: cfg.bonRand ?? null, error: null };
      return { data: null, error: null };
    }
    if (op.tabel === "v_bonuri_comune_status" && cfg.bonInchis && op.filtre.some(f => f[1] === "status" && f[2] === "deschis")) return { data: null, error: null };
    if (op.tabel === "v_bonuri_comune_status") return { data: { id: 77, litri_ramasi: cfg.bonRamasi ?? 400, total_litri_bon: 500, nr_utilaje: 1 }, error: null };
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
      ordine.push(`rpc:${nume}`);
      if (nume === "fn_qr_lookup_pin") {
        if (cfg.pinEroare) return Promise.resolve({ data: null, error: { code: "57014", message: "timeout" } });
        if (cfg.pinDateNevalide) return Promise.resolve({ data: null, error: null });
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
  return { supabase, ops, rpcuri, uploaduri, ordine };
}
const cerere = (corp: Record<string, unknown>) => new Request("http://local/qr-alimentare-submit", {
  method: "POST", headers: { "content-type": "application/json", "user-agent": "UA_T", "x-forwarded-for": "10.0.0.1" }, body: JSON.stringify(corp),
});
const oscar = (extra: Record<string, unknown> = {}) => ({
  active_id: 101, pin: "1234", qr_sursa: "oscar", cantitate_litri: 100, site_id: 4, bon_mode: "individual", qr_cerere_id: K,
  ore_la_alimentare: 1234, km_la_alimentare: null, geo_lat: 44.9, geo_lng: 26.0, ...extra,
});
type Handler = typeof handler;
async function trimiteCu(h: Handler, corp: Record<string, unknown>, cfg: Config = {}) {
  const f = bazaFalsa(cfg);
  const res = await h(cerere(corp), () => ({ supabase: f.supabase }));
  return { ...f, status: res.status, corp: await res.json() };
}
const trimite = (corp: Record<string, unknown>, cfg: Config = {}) => trimiteCu(handler, corp, cfg);
const inserturiAlim = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_alimentari" && o.tip === "insert");
// r3: rezervarea încercării de PIN (rândul „pin_invalid / no match” scris ÎNAINTEA verificării) e separată de rândurile de rezultat
const esteRezervare = (o: Op) => o.tabel === "logistica_qr_submit_log" && o.tip === "insert" && (o.date as Record<string, unknown>)?.error_msg === "no match";
const jurnalTot = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_qr_submit_log" && o.tip === "insert").map(o => o.date as Record<string, unknown>);
const jurnal = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_qr_submit_log" && o.tip === "insert" && !esteRezervare(o)).map(o => o.date as Record<string, unknown>);
const eliberari = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_qr_submit_log" && o.tip === "update");
// încercări rămase numărate: rezervări minus eliberări (cu CAS pe „no match”)
const numarateNet = (ops: Op[]) => ops.filter(esteRezervare).length - eliberari(ops).length;
// F04: citirea limitei pe oră (succese) — distinctă de numărătoarea PIN-urilor greșite, care rulează pe toate căile înaintea PIN-ului
const citireLimitaOra = (ops: Op[]) => ops.some(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select" && o.filtre.some(f => f[1] === "rezultat" && f[2] === "success"));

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
  assertEquals(citireLimitaOra(salvata.ops), false);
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
  assertEquals(citireLimitaOra(r.ops), false);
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
  // Rompetrol și pagina veche: utilajul ca înainte (404). F04 r2 (jak F04 r1 P2): căderea verificării PIN-ului NU mai e „PIN greșit”
  // (401 + „no match” în jurnal, care ar umple contorul de blocare): 503 PIN_INDISPONIBIL, nimic înregistrat
  const rp = { active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300 };
  assertEquals((await trimite(rp, { utilajEroare: true })).status, 404);
  for (const [corp, cfg] of [[rp, { pinEroare: true }], [oscar({ qr_cerere_id: undefined }), { pinEroare: true }], [rp, { pinDateNevalide: true }]] as const) {
    const r = await trimite(corp, cfg);
    assertEquals([r.status, r.corp.cod], [503, "PIN_INDISPONIBIL"]);
    // r3: rezervarea s-a scris înaintea verificării și s-a ELIBERAT (căderea nu consumă bugetul)
    assertEquals(numarateNet(r.ops), 0);
    assertEquals((eliberari(r.ops)[0]?.date as Record<string, unknown>)?.error_msg, "pin: verificarea a picat (rezervare)");
    assertEquals(inserturiAlim(r.ops).length, 0);
  }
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
    const lim = r.ops.find(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select" && o.filtre.some(f => f[1] === "rezultat" && f[2] === "success"));
    // F04: pe șoferul autentificat (sofer_id_match), nu pe PIN-ul brut
    assertEquals(lim?.filtre.map(f => `${f[0]}:${f[1]}`), ["eq:active_id", "eq:sofer_id_match", "eq:rezultat", "gte:created_at", "is:error_msg"]);
    assertEquals(lim?.filtre[1][2], 500);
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
  // varianta B: „bon comun nou” cu tronson e refuzat mai devreme (testul de mai jos); verificarea listei se probează pe „leagă de bon” cu poze
  const bon = { bon_mode: "leaga_bon", bon_comun_id: 77, foto_base64: POZA, foto_pompa_base64: POZA };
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

// ── Varianta B (decizia owner-ului 08.12.2026): „bon comun nou” + tronson = refuz ÎNAINTEA oricărei scrieri ──────────────────────────────
// Verificările întorc abaterile cu un identificator (nu aruncă), ca mutanții de mai jos să fie prinși pe abaterea PROPRIE (nu pe o eroare oarecare).
const CAZURI_B: Array<[string, Record<string, unknown>]> = [];
for (const sursa of ["rompetrol", "benzinarie"]) {
  for (const t of [{ tronson_id: 1001 }, { tronson_nu_stiu: true }]) {
    CAZURI_B.push([`${sursa} ${JSON.stringify(t)}`, { active_id: 101, pin: "1234", qr_sursa: sursa, cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300,
      bon_mode: "creeaza_bon", total_litri_bon: 500, foto_base64: POZA, foto_pompa_base64: POZA, ...t }]);
  }
}
async function abateriB(h: Handler): Promise<string[]> {
  const ab: string[] = [];
  for (const [nume, corp] of CAZURI_B) {
    const r = await trimiteCu(h, corp);
    if (r.status !== 400 || r.corp.cod !== "TRONSON_BON_COMUN_NOU" || r.corp.error !== MESAJ_B) ab.push(`status ${nume}: ${r.status} ${r.corp.cod}`);
    if (r.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert")) ab.push(`bon ${nume}`);
    if (r.uploaduri.length) ab.push(`poze ${nume}`);
    if (inserturiAlim(r.ops).length) ab.push(`alimentare ${nume}`);
    if (r.ops.some(o => o.tip === "update")) ab.push(`update ${nume}`);
    // nici PIN, nici lista tronsoanelor: refuzul e pe forma cererii, înaintea oricărei citiri
    if (r.rpcuri.length) ab.push(`rpc ${nume}: ${r.rpcuri.map(x => x.nume).join(",")}`);
    // r2 (Jakarinos v2 r1 P2): nicio citire de tabel / vedere (utilajul, limita pe oră, bonurile) — orice operație rămasă „select”
    const citiri = r.ops.filter(o => o.tip === "select").map(o => o.tabel);
    if (citiri.length) ab.push(`citire ${nume}: ${citiri.join(",")}`);
    // singura scriere: rândul din jurnalul trimiterilor (ca la celelalte refuzuri de formă)
    const j = jurnal(r.ops);
    if (j.length !== 1 || j[0].rezultat !== "error") ab.push(`jurnal ${nume}: ${JSON.stringify(j)}`);
    if (r.ops.some(o => o.tip === "insert" && o.tabel !== "logistica_qr_submit_log")) ab.push(`alta scriere ${nume}`);
  }
  return ab;
}

Deno.test("varianta B: bon comun NOU + tronson (id sau „nu știu”), Rompetrol / Alte stații = 400 TRONSON_BON_COMUN_NOU, nimic scris, nimic citit", async () => {
  assertEquals(await abateriB(handler), []);
});

Deno.test("varianta B: bon comun NOU fără tronson = calea veche neschimbată (bonul + alimentarea, fără coloanele noi)", async () => {
  for (const extra of [{}, { tronson_id: null, tronson_nu_stiu: false }]) {
    for (const sursa of ["rompetrol", "benzinarie"]) {
      const r = await trimite({ active_id: 101, pin: "1234", qr_sursa: sursa, cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300,
        bon_mode: "creeaza_bon", total_litri_bon: 500, ...extra });
      assertEquals(r.status, 200, JSON.stringify([sursa, extra]));
      assertEquals(r.corp.bon_mode, "creeaza_bon");
      assertMatch(r.corp.bon_comun_cod, /^\d{4}$/);
      assertEquals(r.ops.filter(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert").length, 1);
      const ins = inserturiAlim(r.ops);
      assertEquals(ins.length, 1);
      const d = ins[0].date as Record<string, unknown>;
      assertEquals([d.bon_comun_id, "tronson_id" in d, "tronson_nu_stiu" in d], [77, false, false]);
      assertEquals(r.rpcuri.some(x => x.nume === "fn_tronsoane_santier"), false);
    }
  }
});

Deno.test("varianta B: „leagă de bon” (bon existent) cu tronson rămâne permis; garda BD la INSERT pe aceeași cale = 409 „nimic înregistrat”", async () => {
  // r2 (Jakarinos v2 r1 P2): calea legitimă verificată complet. Baza falsă găsește bonul 77 deschis prin v_bonuri_comune_status (400 L rămași).
  const ok = await trimite(rpTr({ tronson_id: 1001, bon_mode: "leaga_bon", bon_comun_id: 77 }));
  assertEquals(ok.status, 200, JSON.stringify(ok.corp));
  assertEquals(ok.corp.bon_mode, "leaga_bon");
  assertEquals(ok.rpcuri.find(x => x.nume === "fn_tronsoane_santier")?.args, { p_site_id: 4, filtre: [["tronson_id", 1001], ["site_id", 4]] });
  assertEquals(ok.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), false);
  const insOk = inserturiAlim(ok.ops);
  assertEquals(insOk.length, 1);
  const d = insOk[0].date as Record<string, unknown>;
  assertEquals([d.bon_comun_id, d.tronson_id, d.tronson_nu_stiu, d.qr_sursa], [77, 1001, false, "rompetrol"]);
  // aceeași cale, garda BD refuză tronsonul la INSERT (mutat între verificare și scriere): refuz sigur, fără bon nou, fără a doua încercare
  const l = await trimite(rpTr({ tronson_id: 1001, bon_mode: "leaga_bon", bon_comun_id: 77 }), { insertAlimEroare: { code: "23514", message: "TRONSON_INVALID: x" } });
  assertEquals([l.status, l.corp.cod, l.corp.bon_comun_cod], [409, "TRONSON_INVALID", undefined]);
  assertMatch(l.corp.error, /nimic înregistrat/);
  assertEquals(l.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), false);
  assertEquals(inserturiAlim(l.ops).length, 1);
  assertEquals((inserturiAlim(l.ops)[0].date as Record<string, unknown>).bon_comun_id, 77);
  // bonul nu se închide pe un refuz (r3: singura actualizare permisă = eliberarea rezervării PIN-ului, în jurnal)
  assertEquals(l.ops.some(o => o.tip === "update" && o.tabel !== "logistica_qr_submit_log"), false);
});

// Mutanții variantei B: handler.ts cu O schimbare, scris lângă el (aceleași importuri), încărcat dinamic. Fiecare TREBUIE prins de PROPRIA
// abatere; martorul (sursa neschimbată, aceeași cale) = zero abateri; o eroare de încărcare = probă INVALIDĂ (nu „prins”).
// Cere drept de citire / scriere pe folderul funcției (CI: pasul dedicat); fără el, testul e sărit și o spune.
const DIR = new URL(".", import.meta.url);
const PERM = (() => {
  try {
    return Deno.permissions.querySync({ name: "read", path: DIR }).state === "granted" && Deno.permissions.querySync({ name: "write", path: DIR }).state === "granted";
  } catch { return false; }
})();
Deno.test({ name: "varianta B: mutanți — refuzul după bon / după citirea utilajului / după poze / scos / fără „nu știu” sunt prinși pe abaterea proprie; martorul curat", ignore: !PERM, fn: async () => {
  const src = Deno.readTextFileSync(new URL("./handler.ts", import.meta.url)).replace(/\r\n/g, "\n");
  const unic = (t: string, s: string) => { const n = t.split(s).length - 1; if (n !== 1) throw new Error(`„${s.slice(0, 50)}” apare de ${n} ori`); return t.indexOf(s); };
  const i0 = unic(src, "  // Varianta B (owner 08.12.2026): bon comun nou + tronson");
  const fin = 'return json({ error: MESAJ_TRONSON_BON_COMUN_NOU, cod: "TRONSON_BON_COMUN_NOU" }, 400);\n  }\n';
  const i1 = unic(src, fin) + fin.length;
  const bloc = src.slice(i0, i1), fara = src.slice(0, i0) + src.slice(i1);
  const dupa = (t: string, ancora: string, ins: string) => { const k = unic(t, ancora) + ancora.length; return t.slice(0, k) + ins + t.slice(k); };
  const inainte = (t: string, ancora: string, ins: string) => { const k = unic(t, ancora); return t.slice(0, k) + ins + t.slice(k); };
  const mutanti: Array<[string, string, RegExp]> = [
    ["martor", src, /^$/],
    ["refuzul DUPĂ crearea bonului", dupa(fara, "    bonComunId = bonNou.id;\n", bloc), /^bon /],
    // r2 (Jakarinos v2 r1 P2): după citirea utilajului, înaintea PIN-ului = încă „înainte de scrieri”, dar NU înainte de citiri
    ["refuzul după citirea utilajului, înaintea PIN-ului", dupa(fara, "  if (utilajInactiv && !reconciliere) return await refuzInactiv();\n", bloc), /^citire .*logistica_active/],
    ["refuzul după poze, înaintea bonului", inainte(fara, "    codBonNou = await genCodBon(supabase);\n", bloc), /^poze /],
    ["refuzul scos", fara, /^bon /],
    ["fără „nu știu” în condiție", src.replace('if (mode === "creeaza_bon" && cuTronson) {', 'if (mode === "creeaza_bon" && tronson.id != null) {'), /^bon .*nu_stiu/],
  ];
  assert(mutanti[5][1] !== src, "mutantul „nu știu” nu s-a aplicat");
  const prinsi: string[] = [];
  for (const [nume, text, abatere] of mutanti) {
    const f = new URL(`./.mutant_b_${crypto.randomUUID().slice(0, 8)}.ts`, import.meta.url);
    Deno.writeTextFileSync(f, text);
    let ab: string[];
    try {
      const m = await import(f.href);
      ab = await abateriB(m.handler as Handler);
    } catch (e) {
      throw new Error(`${nume}: probă INVALIDĂ (eroare la încărcare / rulare): ${e}`);
    } finally { Deno.removeSync(f); }
    if (nume === "martor") { assertEquals(ab, [], "martorul are abateri"); continue; }
    assert(ab.some(a => abatere.test(a)), `${nume}: NEPRINS pe abaterea proprie ${abatere} (abateri: ${JSON.stringify(ab)})`);
    prinsi.push(nume);
  }
  assertEquals(prinsi.length, 5);
} });

// ── F04 (audit edge 09.12.2026): PIN-ul nu intră în jurnal; limita pe PIN-uri greșite înaintea PIN-ului; eroarea limitelor = refuz distinct ──
const PIN_T = "4821";   // PIN scris de mână, ușor de căutat în orice scriere
const rp = (extra: Record<string, unknown> = {}) => ({ active_id: 101, pin: PIN_T, qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300, ...extra });
const contineSecret = (ops: Op[]) => ops.some(o => o.tip !== "select" && JSON.stringify(o.date ?? null).includes(PIN_T));

Deno.test("F04: PIN-ul NU apare în nicio scriere (jurnal, alimentare), pe refuzuri și pe succes; jurnalul are pin_provided NULL", async () => {
  const cazuri: Array<[string, Record<string, unknown>, Config]> = [
    ["format invalid", rp({ pin: PIN_T + "x" }), {}],
    ["cantitate invalidă", rp({ cantitate_litri: 0 }), {}],
    ["utilaj inexistent", rp(), { utilaj: null }],
    ["PIN greșit", rp(), { sofer: null }],
    ["limită pe oră", rp(), { rateCount: 5 }],
    ["PIN blocat", rp(), { esecuriPinUtilaj: 10 }],
    ["succes rompetrol", rp(), {}],
    ["succes rezervor", oscar({ pin: PIN_T }), {}],
  ];
  for (const [nume, corp, cfg] of cazuri) {
    const r = await trimite(corp, cfg);
    assertEquals(contineSecret(r.ops), false, `${nume}: PIN-ul a ajuns într-o scriere`);
    for (const rand of jurnalTot(r.ops)) assertEquals(rand.pin_provided, null, nume);
    assert(jurnalTot(r.ops).length > 0, `${nume}: jurnalul există în continuare`);
  }
  // după autentificare, jurnalul are identificatorul fără secret (șoferul)
  const ok = await trimite(rp());
  assertEquals(jurnal(ok.ops).find(j => j.rezultat === "success")?.sofer_id_match, 500);
});

Deno.test("F04: prea multe PIN-uri greșite (pe utilaj sau pe IP) → 429 PIN_BLOCAT ÎNAINTEA verificării PIN-ului; sub prag trece", async () => {
  for (const cfg of [{ esecuriPinUtilaj: 10 }, { esecuriPinIp: 10 }, { esecuriPinUtilaj: 25, esecuriPinIp: 25 }]) {
    // r2: rezervorul CU cheia paginii (reconcilierea) = 503 necunoscut, testat separat; aici căile fără reconciliere
    for (const corp of [rp(), oscar({ qr_cerere_id: undefined })]) {
      const r = await trimite(corp, cfg);
      assertEquals([r.status, r.corp.cod], [429, "PIN_BLOCAT"], JSON.stringify(cfg));
      assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_lookup_pin"), false, "PIN-ul nu se mai verifică");
      assertEquals(inserturiAlim(r.ops).length, 0);
      assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
    }
  }
  const sub = await trimite(rp(), { esecuriPinUtilaj: 9, esecuriPinIp: 9 });
  assertEquals(sub.status, 200);
  // numărătoarea: doar PIN-uri reale respinse (pin_invalid + „no match”), în fereastra de 15 minute, pe utilaj și pe IP-ul cererii
  const sel = sub.ops.filter(o => o.tabel === "logistica_qr_submit_log" && o.tip === "select" && o.filtre.some(f => f[2] === "pin_invalid"));
  assertEquals(sel.map(o => o.filtre.map(f => `${f[0]}:${f[1]}=${f[0] === "gte" ? "t" : f[2]}`)).sort(), [
    ["eq:active_id=101", "eq:rezultat=pin_invalid", "eq:error_msg=no match", "gte:created_at=t"],
    ["eq:ip_address=10.0.0.1", "eq:rezultat=pin_invalid", "eq:error_msg=no match", "gte:created_at=t"],
  ]);
  const t = Date.parse(String(sel[0].filtre.find(f => f[0] === "gte")?.[2]));
  assert(Math.abs(Date.now() - 15 * 60 * 1000 - t) < 60_000, "fereastra = 15 minute");
});

Deno.test("F04: eroarea la verificarea limitelor = 503 LIMITA_INDISPONIBILA (refuz distinct), nimic scris în afara jurnalului", async () => {
  const pinLim = await trimite(rp(), { limitaPinEroare: true });
  assertEquals([pinLim.status, pinLim.corp.cod], [503, "LIMITA_INDISPONIBILA"]);
  assertEquals(pinLim.rpcuri.some(x => x.nume === "fn_qr_lookup_pin"), false);
  for (const corp of [rp(), oscar()]) {
    const ora = await trimite(corp, { limitaOraEroare: true });
    assertEquals([ora.status, ora.corp.cod], [503, "LIMITA_INDISPONIBILA"]);
    assertEquals(inserturiAlim(ora.ops).length, 0);
    assertEquals(ora.rpcuri.some(x => x.nume === "fn_qr_alimentare_oscar"), false);
    assertEquals(ora.uploaduri.length, 0);
  }
  // înainte: eroarea citirii devenea „0” și alimentarea trecea; diferit de 429 (limită atinsă)
  assertEquals((await trimite(rp(), { rateCount: 5 })).status, 429);
});

// r2 (jak F04 r1 P1): reconcilierea unei cereri „rezervor” deja salvate NU primește „nimic înregistrat” de la noua limită
Deno.test("F04 r2: reconciliere (rezervor cu cheia paginii) + PIN blocat / limita indisponibilă = 503 NECUNOSCUT, „nu se dublează”, aceeași cheie", async () => {
  for (const cfg of [{ esecuriPinUtilaj: 10, cerereSalvata: true }, { esecuriPinIp: 12, cerereSalvata: true }, { limitaPinEroare: true, cerereSalvata: true }, { numarPinNevalid: NaN, cerereSalvata: true }]) {
    const r = await trimite(oscar(), cfg);
    assertEquals(r.status, 503, JSON.stringify(cfg));
    assertEquals(r.corp.necunoscut, true);
    assertMatch(r.corp.error, /nu se dublează/);
    assert(!/nimic înregistrat/.test(r.corp.error), "nu promite „nimic înregistrat” când cererea poate fi salvată");
    assertEquals(r.rpcuri.some(x => x.nume === "fn_qr_lookup_pin" || x.nume === "fn_qr_alimentare_oscar"), false);
  }
  // pagina veche (fără cheie) și Rompetrol: refuzul sigur, ca în r1
  assertEquals((await trimite(oscar({ qr_cerere_id: undefined }), { esecuriPinUtilaj: 10 })).corp.cod, "PIN_BLOCAT");
  assertEquals((await trimite(rp(), { limitaPinEroare: true })).corp.cod, "LIMITA_INDISPONIBILA");
});

Deno.test("F04 r2: numărătoare nevalidă fără eroare (NaN / null / negativă / fracționară / text) = 503 LIMITA_INDISPONIBILA, nu 429", async () => {
  for (const v of [NaN, null, -1, 1.5, Infinity, "3"]) {
    const pinL = await trimite(rp(), { numarPinNevalid: v });
    assertEquals([pinL.status, pinL.corp.cod], [503, "LIMITA_INDISPONIBILA"], `PIN ${String(v)}`);
    assertEquals(pinL.rpcuri.some(x => x.nume === "fn_qr_lookup_pin"), false);
    const ora = await trimite(rp(), { numarOraNevalid: v });
    assertEquals([ora.status, ora.corp.cod], [503, "LIMITA_INDISPONIBILA"], `oră ${String(v)}`);
    assertEquals(inserturiAlim(ora.ops).length, 0);
  }
});

// r3 (jak F05 r2 P1): încercarea de PIN se numără ÎNAINTEA verificării; fără rezervare scrisă, PIN-ul nu se verifică
Deno.test("F04 r3: PIN greșit — rezervarea (pin_invalid / no match, fără PIN) e scrisă ÎNAINTEA verificării și rămâne numărată; 401", async () => {
  const r = await trimite(rp(), { sofer: null });
  assertEquals(r.status, 401);
  assertEquals(r.ordine.slice(0, 2), ["rezervare", "rpc:fn_qr_lookup_pin"]);
  const rez = r.ops.filter(esteRezervare).map(o => o.date as Record<string, unknown>);
  assertEquals(rez.length, 1);
  assertEquals([rez[0].active_id, rez[0].rezultat, rez[0].error_msg, rez[0].pin_provided, rez[0].ip_address, rez[0].qr_sursa], [101, "pin_invalid", "no match", null, "10.0.0.1", "rompetrol"]);
  assertEquals(numarateNet(r.ops), 1);
  assertEquals(jurnal(r.ops).length, 0, "nu se mai scrie un al doilea rând „no match”");
});

Deno.test("F04 r3: PIN bun — rezervarea se eliberează („pin ok (rezervare)”), alimentarea merge; eliberarea căzută nu oprește alimentarea", async () => {
  for (const corp of [rp(), oscar()]) {
    const r = await trimite(corp);
    assertEquals(r.status, 200);
    assertEquals(numarateNet(r.ops), 0);
    assertEquals((eliberari(r.ops)[0].date as Record<string, unknown>).error_msg, "pin ok (rezervare)");
    assertEquals(eliberari(r.ops)[0].filtre.map(f => `${f[1]}=${f[2]}`), [`id=${7001}`, "rezultat=pin_invalid", "error_msg=no match"]);
  }
  const cazuta = await trimite(rp(), { eliberareEroare: true });
  assertEquals(cazuta.status, 200);
  assertEquals(inserturiAlim(cazuta.ops).length, 1);
});

Deno.test("F04 r3: rezervarea nu se poate scrie → PIN-ul NU se verifică: 503 identic pentru PIN bun și greșit; reconcilierea = necunoscut", async () => {
  const raspunsuri: string[] = [];
  for (const cfg of [{ jurnalScriereEroare: true }, { jurnalScriereEroare: true, sofer: null }]) {
    const r = await trimite(rp(), cfg);
    assertEquals([r.status, r.corp.cod], [503, "PIN_INDISPONIBIL"]);
    assertEquals(r.rpcuri.length, 0, "fără verificarea PIN-ului");
    assertEquals(inserturiAlim(r.ops).length, 0);
    raspunsuri.push(JSON.stringify([r.status, r.corp]));
  }
  assertEquals(raspunsuri[0], raspunsuri[1]);
  const rec = await trimite(oscar(), { jurnalScriereEroare: true, cerereSalvata: true });
  assertEquals(rec.status, 503); assertEquals(rec.corp.necunoscut, true);
  assertEquals(rec.rpcuri.length, 0);
});

Deno.test({ name: "F04: mutanți — fiecare prins pe propria probă; martorul (sursa curată) trece TOATE probele fără abatere", ignore: !PERM, fn: async () => {
  const src = Deno.readTextFileSync(new URL("./handler.ts", import.meta.url)).replace(/\r\n/g, "\n");
  const inl = (din: string, in_: string) => { if (src.split(din).length !== 2) throw new Error(`mutant: „${din.slice(0, 60)}” nu apare exact o dată`); return src.replace(din, () => in_); };
  const blocLim = src.slice(src.indexOf("  const lp = await limitaEsecuriPin("), src.indexOf("  // r3 (jak F05 r2 P1): încercarea se numără"));
  const blocRez = src.slice(src.indexOf("  const rezervare = await rezervaIncercarePin("), src.indexOf("  const { data: soferiData, error: pinErr }"));
  // probele (abaterea fiecăruia); martorul le rulează pe TOATE și trebuie să dea false peste tot (r2, jak F04 r1 P2)
  // r3: limita și numărătorile nevalide (NaN) sunt în _shared/qrPinLimita.ts → mutanții lor în _shared/p1_qrPinLimita_test.ts
  const probe: Record<string, (h: Handler) => Promise<boolean>> = {
    pinInJurnal: async (h) => contineSecret((await trimiteCu(h, rp(), { rateCount: 5 })).ops),
    limitaDupaPin: async (h) => (await trimiteCu(h, rp(), { esecuriPinUtilaj: 10 })).rpcuri.some(x => x.nume === "fn_qr_lookup_pin"),
    eroareLimitaPin: async (h) => (await trimiteCu(h, rp(), { limitaPinEroare: true })).status !== 503,
    eroareLimitaOra: async (h) => inserturiAlim((await trimiteCu(h, rp(), { limitaOraEroare: true })).ops).length > 0,
    reconciliereRefuzSigur: async (h) => (await trimiteCu(h, oscar(), { esecuriPinUtilaj: 10, cerereSalvata: true })).corp.necunoscut !== true,
    caderePinCaNoMatch: async (h) => numarateNet((await trimiteCu(h, rp(), { pinEroare: true })).ops) > 0,
    rezervareObligatorie: async (h) => (await trimiteCu(h, rp(), { jurnalScriereEroare: true, sofer: null })).rpcuri.some(x => x.nume === "fn_qr_lookup_pin"),
    rezervareInainteaPin: async (h) => { const r = await trimiteCu(h, rp(), { sofer: null }); return r.ordine.indexOf("rezervare") > r.ordine.indexOf("rpc:fn_qr_lookup_pin"); },
  };
  const mutanti: Array<[string, string, string]> = [
    ["PIN-ul înapoi în jurnal", inl("active_id: data.active_id ?? null, pin_provided: null,", "active_id: data.active_id ?? null, pin_provided: data.pin ?? null,"), "pinInJurnal"],
    ["limita PIN DUPĂ verificarea PIN-ului", src.replace(blocLim, "").replace("  const sofer = soferiData.length > 0", blocLim + "  const sofer = soferiData.length > 0"), "limitaDupaPin"],
    ["eroarea limitei PIN ignorată", inl("  if (lp.eroare) {", "  if (lp.eroare && false) {"), "eroareLimitaPin"],
    ["eroarea limitei pe oră = 0", inl("if (error || !numarValid(count)) return { ok: false, count: 0, eroare: true };", "if (error || !numarValid(count)) return { ok: true, count: 0 };"), "eroareLimitaOra"],
    ["reconcilierea primește refuz sigur", inl("  if (!lp.ok && reconciliere) return await necunoscutInainte(lp.eroare ? \"limita pin (citirea)\" : \"limita pin (blocat)\");\n", ""), "reconciliereRefuzSigur"],
    ["căderea PIN-ului = „no match” (codul vechi)", inl("const pinIndisponibil = !!pinErr || !Array.isArray(soferiData);", "const pinIndisponibil = false && (!!pinErr || !Array.isArray(soferiData));").replace("const sofer = soferiData.length > 0 ? soferiData[0] : null;", "const sofer = Array.isArray(soferiData) && soferiData.length > 0 ? soferiData[0] : null;"), "caderePinCaNoMatch"],
    ["rezervarea eșuată nu oprește verificarea", inl("  if (rezervare === null) return json({ error: MESAJ_PIN_INDISPONIBIL, cod: \"PIN_INDISPONIBIL\" }, 503);\n", ""), "rezervareObligatorie"],
    ["rezervarea DUPĂ verificarea PIN-ului", src.replace(blocRez, "").replace("  const pinIndisponibil = !!pinErr", blocRez + "  const pinIndisponibil = !!pinErr"), "rezervareInainteaPin"],
  ];
  const incarca = async (text: string) => {
    const f = new URL(`./.mutant_f04_${crypto.randomUUID().slice(0, 8)}.ts`, import.meta.url);
    Deno.writeTextFileSync(f, text);
    try { return (await import(f.href)).handler as Handler; } finally { Deno.removeSync(f); }
  };
  // martorul: aceeași cale de încărcare, toate probele = false
  const martor = await incarca(src);
  for (const [nume, proba] of Object.entries(probe)) assertEquals(await proba(martor), false, `martorul are abatere pe ${nume}`);
  const prinsi: string[] = [];
  for (const [nume, text, proba] of mutanti) {
    assert(text !== src, `${nume}: mutantul nu s-a aplicat`);
    let prins: boolean;
    try { prins = await probe[proba](await incarca(text)); }
    catch (e) { throw new Error(`${nume}: probă INVALIDĂ (eroare la încărcare / rulare): ${e}`); }
    assert(prins, `${nume}: NEPRINS pe proba ${proba}`);
    prinsi.push(nume);
  }
  assertEquals(prinsi.length, 8);
} });

// ── v13 (29.12.2026): cheia cererii la Rompetrol / Alte stații („individual” / „leagă de bon”) ─────────────────────────────────────────────
// Valorile așteptate scrise de mână (L25). Rândul cheii = ce ar fi scris prima trimitere (coloanele din COLOANE_CERERE_STATIE).
const K2 = "9b1d4c2e-6a7f-4b3c-8d2e-0f1a2b3c4d5e";
const DUP_CHEIE = { code: "23505", message: 'duplicate key value violates unique constraint "logistica_alimentari_qr_cerere_id_key"' };
const st = (extra: Record<string, unknown> = {}) => ({ active_id: 101, pin: "1234", qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4, ore_la_alimentare: 1300,
  bon_mode: "individual", qr_cerere_id: K2, ...extra });
const RAND = (extra: Record<string, unknown> = {}) => ({ id: 4300, active_id: 101, qr_sofer_id: 500, qr_sursa: "rompetrol", cantitate_litri: 50, site_id: 4,
  bon_comun_id: null, tronson_id: null, tronson_nu_stiu: false, ore_la_alimentare: 1300, km_la_alimentare: null, qr_status: "pending_match", ...extra });
const cautariCheie = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_alimentari" && o.tip === "select");
const actualizariBon = (ops: Op[]) => ops.filter(o => o.tabel === "logistica_bonuri_comune" && o.tip === "update");

Deno.test("v13 fără cheie: Rompetrol / Alte stații / leagă de bon = calea de dinainte (fără căutare, fără coloana cheii, fără cu_cheie)", async () => {
  for (const corp of [st({ qr_cerere_id: undefined }), st({ qr_cerere_id: null }), st({ qr_sursa: "benzinarie", qr_cerere_id: undefined, foto_base64: POZA }),
    st({ qr_cerere_id: undefined, bon_mode: "leaga_bon", bon_comun_id: 77 })]) {
    const r = await trimite(corp, { randCheie: RAND() });
    assertEquals(r.status, 200, JSON.stringify(corp));
    assertEquals(cautariCheie(r.ops).length, 0);
    const ins = inserturiAlim(r.ops);
    assertEquals(ins.length, 1);
    assertEquals("qr_cerere_id" in (ins[0].date as Record<string, unknown>), false);
    assertEquals(["cu_cheie" in r.corp, "deja" in r.corp], [false, false]);
    assert(r.uploaduri.every(c => /^101\/\d+_(bon|pompa)_[a-z0-9]+\.jpg$/.test(c)), r.uploaduri.join(","));
  }
  // eroarea INSERT-ului fără cheie: mesajul de dinainte, fără „necunoscut”
  const e = await trimite(st({ qr_cerere_id: undefined }), { insertAlimEroare: { code: "57014", message: "timeout" } });
  assertEquals([e.status, e.corp.error, e.corp.necunoscut], [500, "Eroare salvare. Încearcă din nou.", undefined]);
});

Deno.test("v13 cheie invalidă = 400 CERERE_INVALIDA ÎNAINTEA oricărei citiri (utilaj, PIN), nimic scris în afara jurnalului", async () => {
  for (const k of ["nu-e-uuid", 5, "", "9b1d4c2e6a7f4b3c8d2e0f1a2b3c4d5e", true]) {
    for (const extra of [{}, { bon_mode: "leaga_bon", bon_comun_id: 77 }, { qr_sursa: "benzinarie" }]) {
      const r = await trimite(st({ qr_cerere_id: k, ...extra }));
      assertEquals([r.status, r.corp.cod], [400, "CERERE_INVALIDA"], JSON.stringify([k, extra]));
      assertEquals(r.rpcuri.length, 0);
      assertEquals(r.ops.filter(o => o.tip === "select").length, 0);
      assertEquals(inserturiAlim(r.ops).length, 0);
      assertEquals(r.uploaduri.length, 0);
      assertEquals(jurnal(r.ops).map(j => j.error_msg), ["cheie: cerere invalida"]);
    }
  }
});

Deno.test("v13 bon comun NOU: cheia ignorată (nici verificată, nici scrisă) — răspunsul și scrierile de dinainte", async () => {
  for (const k of [K2, "nu-e-uuid"]) {
    const r = await trimite(st({ bon_mode: "creeaza_bon", total_litri_bon: 500, qr_cerere_id: k }), { randCheie: RAND() });
    assertEquals(r.status, 200, String(k));
    assertEquals(cautariCheie(r.ops).length, 0);
    assertEquals("qr_cerere_id" in (inserturiAlim(r.ops)[0].date as Record<string, unknown>), false);
    assertEquals(["cu_cheie" in r.corp, r.corp.bon_mode], [false, "creeaza_bon"]);
    assertMatch(r.corp.bon_comun_cod, /^\d{4}$/);
  }
});

Deno.test("v13 cheie nouă: căutarea DUPĂ PIN, INSERT-ul cu cheia (litere mici), cu_cheie: true, pozele pe calea cheie + sha256", async () => {
  const r = await trimite(st({ qr_cerere_id: K2.toUpperCase(), foto_base64: POZA, foto_pompa_base64: "data:image/png;base64," + btoa("png") }), { randCheie: null });
  assertEquals(r.status, 200);
  assertEquals([r.corp.success, r.corp.cu_cheie, r.corp.deja, r.corp.alimentare_id, r.corp.status], [true, true, false, 901, "pending_match"]);
  assertEquals(r.corp.message, "✅ Alimentare 50L Rompetrol (CARD GAZPET) înregistrată.");
  assertEquals(cautariCheie(r.ops).map(o => o.filtre), [[["eq", "qr_cerere_id", K2]]]);
  assert(r.ordine.indexOf("rpc:fn_qr_lookup_pin") < r.ordine.indexOf("cautare"), r.ordine.join(","));
  const d = inserturiAlim(r.ops)[0].date as Record<string, unknown>;
  assertEquals([d.qr_cerere_id, d.qr_foto_path, d.qr_foto_pompa_path], [K2, `101/rompetrol_${K2}_bon_${SHA_POZA}.jpg`, `101/rompetrol_${K2}_pompa_${SHA_PNG}.png`]);
  assertEquals(r.uploaduri, [`101/rompetrol_${K2}_bon_${SHA_POZA}.jpg`, `101/rompetrol_${K2}_pompa_${SHA_PNG}.png`]);
  // fișierul există deja pe cale (prima trimitere l-a urcat, apoi rezultat necunoscut fără rând) = aceeași cale, nu fișier nou; altă eroare = fără poză
  const ex = await trimite(st({ foto_base64: POZA }), { randCheie: null, upload: () => ({ error: { statusCode: "409", message: "The resource already exists" } }) });
  assertEquals((inserturiAlim(ex.ops)[0].date as Record<string, unknown>).qr_foto_path, `101/rompetrol_${K2}_bon_${SHA_POZA}.jpg`);
  const jos = await trimite(st({ foto_base64: POZA }), { randCheie: null, upload: () => ({ error: { statusCode: "500", message: "down" } }) });
  assertEquals([jos.status, (inserturiAlim(jos.ops)[0].date as Record<string, unknown>).qr_foto_path], [200, null]);
  // leagă de bon cu cheia: INSERT-ul cu cheia și bonul; Alte stații: aceeași regulă
  const lb = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: null });
  assertEquals([lb.status, lb.corp.cu_cheie], [200, true]);
  const dl = inserturiAlim(lb.ops)[0].date as Record<string, unknown>;
  assertEquals([dl.qr_cerere_id, dl.bon_comun_id], [K2, 77]);
  const bz = await trimite(st({ qr_sursa: "benzinarie" }), { randCheie: null });
  assertEquals([(inserturiAlim(bz.ops)[0].date as Record<string, unknown>).qr_cerere_id, bz.corp.status], [K2, "review_birou"]);
});

Deno.test("v13 retrimitere, aceleași date = succesul alimentării existente: fără INSERT, fără fișier, fără limita pe oră (și atinsă)", async () => {
  const cazuri: Array<[string, Record<string, unknown>, Config]> = [
    ["individual", st({ foto_base64: POZA, foto_pompa_base64: POZA }), { randCheie: RAND(), rateCount: 5 }],
    ["litri la 2 zecimale", st({ cantitate_litri: 50.004 }), { randCheie: RAND(), rateCount: 5 }],
    ["Alte stații", st({ qr_sursa: "benzinarie" }), { randCheie: RAND({ qr_sursa: "benzinarie", qr_status: "review_birou" }) }],
    ["tronson", st({ tronson_id: 1001 }), { randCheie: RAND({ tronson_id: 1001 }) }],
    ["nu știu", st({ tronson_nu_stiu: true }), { randCheie: RAND({ tronson_nu_stiu: true }) }],
    ["km (mașină, kilometrajul scris la ore)", st({ active_id: 102, ore_la_alimentare: 150000 }), { utilaj: AUTO, randCheie: RAND({ active_id: 102, ore_la_alimentare: null, km_la_alimentare: 150000 }) }],
    ["leagă de bon (id), bonul închis între timp", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND({ bon_comun_id: 77 }) }],
    ["leagă de bon (cod)", st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { randCheie: RAND({ bon_comun_id: 77 }), bonRand: { cod_bon: "4821" } }],
    ["utilaj scos din uz după prima trimitere", st(), { randCheie: RAND(), utilaj: { ...UTILAJ, deep_sleep: true } }],
  ];
  for (const [nume, corp, cfg] of cazuri) {
    const r = await trimite(corp, cfg);
    assertEquals(r.status, 200, nume);
    assertEquals([r.corp.success, r.corp.deja, r.corp.cu_cheie, r.corp.alimentare_id], [true, true, true, 4300], nume);
    assertMatch(r.corp.message, /^✅ Alimentarea era deja înregistrată \(nu s-a dublat\): /, nume);
    assertEquals(inserturiAlim(r.ops).length, 0, nume);
    assertEquals(r.uploaduri.length, 0, nume);
    assertEquals(citireLimitaOra(r.ops), false, nume);
    assertEquals(r.rpcuri.some(x => x.nume === "fn_tronsoane_santier"), false, nume);
    assertEquals(r.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), false, nume);
    const j = jurnal(r.ops);
    assertEquals([j.length, j[0].rezultat, j[0].alimentare_id, j[0].error_msg], [1, "success", 4300, "deja inregistrata (aceeasi cerere)"], nume);
  }
});

Deno.test("v13 retrimitere, date diferite = 409 CERERE_ALTA, fără nimic din rândul altei cereri, nimic scris", async () => {
  const cazuri: Array<[string, Record<string, unknown>, Config]> = [
    ["alt utilaj", st(), { randCheie: RAND({ active_id: 102 }) }],
    ["alt șofer", st(), { randCheie: RAND({ qr_sofer_id: 501 }) }],
    ["altă sursă", st(), { randCheie: RAND({ qr_sursa: "benzinarie" }) }],
    ["cheia rezervorului", st(), { randCheie: RAND({ qr_sursa: "oscar", qr_status: "matched_oscar" }) }],
    ["alți litri", st({ cantitate_litri: 51 }), { randCheie: RAND() }],
    ["alt șantier", st({ site_id: 6 }), { randCheie: RAND() }],
    ["fără șantier", st({ site_id: null }), { randCheie: RAND() }],
    ["alte ore", st({ ore_la_alimentare: 1301 }), { randCheie: RAND() }],
    ["km în loc de ore", st({ ore_la_alimentare: null, km_la_alimentare: 1300 }), { randCheie: RAND() }],
    ["alt tronson", st({ tronson_id: 1002 }), { randCheie: RAND({ tronson_id: 1001 }) }],
    ["nu știu vs tronson", st({ tronson_nu_stiu: true }), { randCheie: RAND({ tronson_id: 1001 }) }],
    ["individual vs bon", st(), { randCheie: RAND({ bon_comun_id: 77 }) }],
    ["bon vs individual", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND() }],
    ["alt bon (id)", st({ bon_mode: "leaga_bon", bon_comun_id: 78 }), { randCheie: RAND({ bon_comun_id: 77 }) }],
    ["alt bon (cod)", st({ bon_mode: "leaga_bon", bon_cod: "4822" }), { randCheie: RAND({ bon_comun_id: 77 }), bonRand: { cod_bon: "4821" } }],
    ["bonul rândului negăsit", st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { randCheie: RAND({ bon_comun_id: 77 }), bonRand: null }],
  ];
  for (const [nume, corp, cfg] of cazuri) {
    const r = await trimite(corp, cfg);
    assertEquals([r.status, r.corp.cod], [409, "CERERE_ALTA"], nume);
    assertEquals(Object.keys(r.corp).sort(), ["cod", "error"], nume);   // nici id-ul, nici datele rândului
    assertEquals(r.corp.error, "Trimiterea aceasta a fost deja înregistrată cu alte date. Întreabă biroul înainte să mai trimiți.", nume);
    assertEquals(inserturiAlim(r.ops).length, 0, nume);
    assertEquals(r.uploaduri.length, 0, nume);
    assertEquals(actualizariBon(r.ops).length, 0, nume);
    assertEquals(jurnal(r.ops).map(j => j.error_msg), ["cheie: CERERE_ALTA (retrimitere)"], nume);
  }
  // codul bonului rândului nu se poate citi = necunoscut (503), nu „alte date”
  const e = await trimite(st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { randCheie: RAND({ bon_comun_id: 77 }), bonRandEroare: true });
  assertEquals([e.status, e.corp.necunoscut], [503, true]);
});

Deno.test("v13 PIN-ul ÎNAINTEA oricărui răspuns despre cererea existentă; PIN blocat / indisponibil cu cheia = necunoscut (503)", async () => {
  const gresit = await trimite(st(), { randCheie: RAND(), sofer: null });
  assertEquals([gresit.status, gresit.corp.error], [401, "PIN invalid sau inactiv"]);
  assertEquals(cautariCheie(gresit.ops).length, 0);
  // alt șofer (PIN bun, al altcuiva) pe cheia existentă: CERERE_ALTA fără datele primului
  const altul = await trimite(st(), { randCheie: RAND(), sofer: { employee_id: 501, nume: "SOFER_T DOI" } });
  assertEquals([altul.status, altul.corp.cod, JSON.stringify(altul.corp).includes("SOFER_T")], [409, "CERERE_ALTA", false]);
  for (const cfg of [{ esecuriPinUtilaj: 10 }, { limitaPinEroare: true }, { pinEroare: true }, { jurnalScriereEroare: true }, { utilajEroare: true }] as Config[]) {
    const r = await trimite(st(), { ...cfg, randCheie: RAND() });
    assertEquals([r.status, r.corp.necunoscut], [503, true], JSON.stringify(cfg));
    assertMatch(r.corp.error, /nu se dublează/);
    assertEquals(cautariCheie(r.ops).length, 0);
    assertEquals(inserturiAlim(r.ops).length, 0);
  }
});

Deno.test("v13 citirea cheii picată = 503 necunoscut: fără INSERT orb, fără poze, fără limita pe oră", async () => {
  const r = await trimite(st({ foto_base64: POZA }), { cautareEroare: true });
  assertEquals([r.status, r.corp.necunoscut], [503, true]);
  assertEquals(inserturiAlim(r.ops).length, 0);
  assertEquals(r.uploaduri.length, 0);
  assertEquals(citireLimitaOra(r.ops), false);
});

Deno.test("v13 cursa: 23505 PE INDEXUL CHEII → rândul celeilalte cereri recitit: aceleași date = „deja”, altele = CERERE_ALTA; alt 23505 / recitire picată = necunoscut", async () => {
  const deja = await trimite(st({ foto_base64: POZA }), { randCheie: null, insertAlimEroare: DUP_CHEIE, randCheieDupaInsert: RAND() });
  assertEquals([deja.status, deja.corp.deja, deja.corp.cu_cheie, deja.corp.alimentare_id], [200, true, true, 4300]);
  assertEquals(inserturiAlim(deja.ops).length, 1);
  assertEquals(cautariCheie(deja.ops).length, 2);
  // poza pe calea cheii: aceeași ca a câștigătoarei (același conținut), nu un al doilea fișier aleator
  assertEquals(deja.uploaduri, [`101/rompetrol_${K2}_bon_${SHA_POZA}.jpg`]);
  assertEquals(jurnal(deja.ops).map(j => [j.rezultat, j.error_msg]), [["success", "deja inregistrata (aceeasi cerere)"]]);
  const alta = await trimite(st(), { randCheie: null, insertAlimEroare: DUP_CHEIE, randCheieDupaInsert: RAND({ cantitate_litri: 60 }) });
  assertEquals([alta.status, alta.corp.cod], [409, "CERERE_ALTA"]);
  assertEquals(jurnal(alta.ops).map(j => j.error_msg), ["cheie: CERERE_ALTA (cursa)"]);
  for (const cfg of [{ recitireEroare: true }, { randCheieDupaInsert: null }] as Config[]) {
    const r = await trimite(st(), { randCheie: null, insertAlimEroare: DUP_CHEIE, ...cfg });
    assertEquals([r.status, r.corp.necunoscut], [503, true], JSON.stringify(cfg));
  }
  // 23505 pe ALT index (sau alt nume care doar începe la fel) = nu e cheia: eroare, cu cheia = necunoscut (500), fără recitire
  for (const message of ['duplicate key value violates unique constraint "logistica_alimentari_pkey"',
    'duplicate key value violates unique constraint "logistica_alimentari_qr_cerere_id_key2"']) {
    const r = await trimite(st(), { randCheie: null, insertAlimEroare: { code: "23505", message }, randCheieDupaInsert: RAND() });
    assertEquals([r.status, r.corp.necunoscut, r.corp.deja], [500, true, undefined], message);
    assertEquals(cautariCheie(r.ops).length, 1);
  }
});

Deno.test("v13 confirmarea pierdută: eroarea INSERT-ului cu cheia = necunoscut (500, „nu se dublează”); retrimiterea găsește rândul → „deja”", async () => {
  for (const err of [{ code: "57014", message: "timeout" }, { message: "fetch failed" }]) {
    const r = await trimite(st(), { randCheie: null, insertAlimEroare: err as { code: string; message: string } });
    assertEquals([r.status, r.corp.necunoscut], [500, true]);
    assertEquals(r.corp.error, "Nu știm dacă alimentarea s-a salvat. Apasă din nou «Trimite» — nu se dublează.");
  }
  // a doua apăsare (aceeași cheie): rândul primei trimiteri există → succesul ei, nicio alimentare nouă
  const doi = await trimite(st(), { randCheie: RAND() });
  assertEquals([doi.status, doi.corp.deja, doi.corp.alimentare_id, inserturiAlim(doi.ops).length], [200, true, 4300, 0]);
});

Deno.test("v13 efectul de după INSERT (închiderea bonului ≤ 5 L): cu cheia doar pe bonul încă deschis (CAS); retrimiterea îl completează; fără cheie ca înainte", async () => {
  const filtre = (r: { ops: Op[] }) => actualizariBon(r.ops).map(o => o.filtre.map(f => `${f[1]}=${f[2]}`));
  // prima trimitere cu cheia: bonul ajunge la 3 L → închis, doar dacă e încă deschis
  // (baza falsă dă aceiași litri rămași înainte și după: 3 L cer o alimentare de cel mult 3,5 L)
  const prima = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77, cantitate_litri: 3 }), { randCheie: null, bonRamasi: 3 });
  assertEquals(prima.status, 200);
  assertEquals(filtre(prima), [["id=77", "status=deschis"]]);
  assertEquals((actualizariBon(prima.ops)[0].date as Record<string, unknown>).status, "inchis");
  // prima a căzut între INSERT și închidere → retrimiterea („deja”) o completează, tot cu CAS (un bon deja închis nu se rescrie)
  const reluare = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND({ bon_comun_id: 77 }), bonRamasi: 3 });
  assertEquals([reluare.status, reluare.corp.deja], [200, true]);
  assertEquals(filtre(reluare), [["id=77", "status=deschis"]]);
  // cursa pierdută: la fel (o singură actualizare condiționată, nu una necondiționată)
  const cursa = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77, cantitate_litri: 3 }), { randCheie: null, insertAlimEroare: DUP_CHEIE,
    randCheieDupaInsert: RAND({ bon_comun_id: 77, cantitate_litri: 3 }), bonRamasi: 3 });
  assertEquals([cursa.status, cursa.corp.deja], [200, true]);
  assertEquals(filtre(cursa), [["id=77", "status=deschis"]]);
  // peste prag: nimic; fără cheie: actualizarea de dinainte (fără condiția pe stare)
  assertEquals(filtre(await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND({ bon_comun_id: 77 }), bonRamasi: 40 })), []);
  assertEquals(filtre(await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77, cantitate_litri: 3, qr_cerere_id: undefined }), { bonRamasi: 3 })), [["id=77"]]);
});

Deno.test("v13 rezervorul neschimbat: răspunsul fără cu_cheie, cheia nu se caută ca la stații", async () => {
  const r = await trimite(oscar());
  assertEquals([r.status, "cu_cheie" in r.corp], [200, false]);
  assertEquals(cautariCheie(r.ops).map(o => o.filtre), [[["eq", "qr_cerere_id", K]]]);
});

// ── r2 (jak #1554 r1 P2): cursa a doua cerere identică — cheia citită liberă, apoi prima cerere salvează (și închide bonul / consumă litrii /
// ultima trimitere din limita pe oră); refuzul celei de-a doua se bazează pe starea schimbată chiar de prima → recitirea cheii întâi.
const TR_BD = { code: "23514", message: "TRONSON_INVALID: tronsonul 1003 nu este al proiectului santierului 4" };
const MESAJ_TR_INVALID = "Tronsonul ales nu mai e în lista șantierului (nimic înregistrat). Reîncarcă pagina și alege din nou tronsonul sau «nu știu».";
Deno.test("r2 cursa: orice refuz de după citirea cheii recitește cheia — rândul primei cereri (aceleași date) = „deja”, nu 404 / 400 / 429 / 409", async () => {
  const cazuri: Array<[string, Record<string, unknown>, Config]> = [
    ["bon închis (id)", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonInchis: true }],
    ["bon închis (cod)", st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonInchis: true, bonRand: { cod_bon: "4821" } }],
    ["bon fără litri (id)", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonRamasi: 20 }],
    ["bon fără litri (cod)", st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonRamasi: 20, bonRand: { cod_bon: "4821" } }],
    ["limita pe oră atinsă", st(), { randCheieSecventa: [null, RAND()], rateCount: 5 }],
    ["limita pe oră indisponibilă", st(), { randCheieSecventa: [null, RAND()], limitaOraEroare: true }],
    ["utilaj scos din uz", st(), { randCheieSecventa: [null, RAND()], utilaj: { ...UTILAJ, deep_sleep: true } }],
    ["tronson scos din listă", st({ tronson_id: 1003 }), { randCheieSecventa: [null, RAND({ tronson_id: 1003 })] }],
    ["tronson: lista indisponibilă", st({ tronson_id: 1001 }), { randCheieSecventa: [null, RAND({ tronson_id: 1001 })], rpcTronsoane: () => ({ data: null, error: { code: "57014", message: "timeout" } }) }],
    ["tronson refuzat de BD la INSERT", st({ tronson_id: 1001 }), { randCheieSecventa: [null, RAND({ tronson_id: 1001 })], insertAlimEroare: TR_BD }],
  ];
  for (const [nume, corp, cfg] of cazuri) {
    const r = await trimite(corp, cfg);
    assertEquals(r.status, 200, nume);
    assertEquals([r.corp.success, r.corp.deja, r.corp.cu_cheie, r.corp.alimentare_id], [true, true, true, 4300], nume);
    assertMatch(r.corp.message, /^✅ Alimentarea era deja înregistrată \(nu s-a dublat\): 50L\./, nume);
    assertEquals(cautariCheie(r.ops).length, 2, nume);
    assertEquals(r.uploaduri.length, 0, nume);
    assertEquals(r.ops.some(o => o.tabel === "logistica_bonuri_comune" && o.tip === "insert"), false, nume);
    const j = jurnal(r.ops);
    assertEquals(j.map(x => [x.rezultat, x.alimentare_id, x.error_msg]), [["success", 4300, "deja inregistrata (aceeasi cerere)"]], nume);
  }
  // fără INSERT pe toate căile, în afară de cea în care refuzul vine chiar de la INSERT (garda BD)
  assertEquals(inserturiAlim((await trimite(cazuri[0][1], cazuri[0][2])).ops).length, 0);
  // rândul găsit la recitire are ALTE date = CERERE_ALTA (fără datele lui), nu refuzul bonului
  const alta = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77, cantitate_litri: 60 })], bonInchis: true });
  assertEquals([alta.status, alta.corp.cod, Object.keys(alta.corp).sort()], [409, "CERERE_ALTA", ["cod", "error"]]);
  assertEquals(jurnal(alta.ops).map(x => x.error_msg), ["cheie: CERERE_ALTA (recitire: bon inchis)"]);
  // recitirea picată = necunoscut (503, „nu se dublează”), nu refuzul sigur al bonului; nimic scris
  const pic = await trimite(st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, "eroare"], bonInchis: true });
  assertEquals([pic.status, pic.corp.necunoscut], [503, true]);
  assertMatch(pic.corp.error, /nu se dublează/);
  assertEquals(inserturiAlim(pic.ops).length, 0);
  assertEquals(jurnal(pic.ops).map(x => x.error_msg), ["cheie: recitirea inaintea refuzului (bon inchis) a picat"]);
});

Deno.test("r2 cursa: cheia tot liberă la recitire = refuzul de dinainte (același mesaj); fără cheie = fără recitire", async () => {
  const cazuri: Array<[string, Record<string, unknown>, Config, number, string]> = [
    ["bon închis", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { bonInchis: true }, 404, "Bon inexistent sau închis"],
    ["bon închis (cod)", st({ bon_mode: "leaga_bon", bon_cod: "4821" }), { bonInchis: true }, 404, "Bon inexistent sau închis. Verifică codul."],
    ["bon fără litri", st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { bonRamasi: 20 }, 400, "Bonul mai are doar 20L disponibili (ceri 50L)"],
    ["bon lipsă", st({ bon_mode: "leaga_bon" }), {}, 400, "Specificați bon_comun_id sau bon_cod"],
    ["limita pe oră", st(), { rateCount: 5 }, 429, "Prea multe submituri. Așteaptă 60 min sau contactează biroul."],
    ["utilaj inactiv", st(), { utilaj: { ...UTILAJ, vandut: true } }, 403, "Utilajul nu mai e activ - contactează biroul"],
    ["tronson străin", st({ tronson_id: 1003 }), {}, 409, MESAJ_TR_INVALID],
    ["tronson refuzat de BD", st({ tronson_id: 1001 }), { insertAlimEroare: TR_BD }, 409, MESAJ_TR_INVALID],
  ];
  for (const [nume, corp, cfg, status, mesaj] of cazuri) {
    const cu = await trimite(corp, { ...cfg, randCheieSecventa: [null] });
    assertEquals([cu.status, cu.corp.error], [status, mesaj], `cu cheia: ${nume}`);
    assertEquals(cautariCheie(cu.ops).length, 2, `cu cheia: ${nume}`);
    assertEquals(inserturiAlim(cu.ops).length, nume === "tronson refuzat de BD" ? 1 : 0, nume);
    const fara = await trimite({ ...corp, qr_cerere_id: undefined }, cfg);
    assertEquals([fara.status, fara.corp.error], [status, mesaj], `fără cheie: ${nume}`);
    assertEquals(cautariCheie(fara.ops).length, 0, `fără cheie: ${nume}`);
  }
});

// Decizia coordonatorului (29.12.2026): pozele NU sunt în identitatea cererii — după reîncărcare șoferul refotografiază același bon.
const POZA2 = "data:image/jpeg;base64," + btoa("alta-poza-a-aceluiasi-bon");
Deno.test("r2 poze: altă poză, aceleași date = „deja” — poza rândului rămâne (nicio scriere pe rând), nicio urcare nouă", async () => {
  for (const corp of [st({ foto_base64: POZA2 }), st({ foto_pompa_base64: POZA2 }), st({ foto_base64: POZA2, foto_pompa_base64: POZA })]) {
    const r = await trimite(corp, { randCheie: RAND() });
    assertEquals([r.status, r.corp.deja, r.corp.cu_cheie, r.corp.alimentare_id], [200, true, true, 4300]);
    assertEquals(r.uploaduri, []);
    assertEquals(r.ops.filter(o => o.tabel === "logistica_alimentari" && o.tip !== "select").length, 0);   // fără INSERT, fără UPDATE pe rând
  }
  // fără poză la retrimitere (poza primei trimiteri a urcat) = tot „deja”
  const fara = await trimite(st(), { randCheie: RAND() });
  assertEquals([fara.status, fara.corp.deja], [200, true]);
});

// Mutanții gărzilor v13: handler.ts cu O schimbare, încărcat dinamic; fiecare prins pe proba PROPRIE; martorul (sursa curată) = toate probele false.
Deno.test({ name: "v13: mutanți pe gărzile cheii — fiecare prins pe propria probă; martorul curat", ignore: !PERM, fn: async () => {
  const src = Deno.readTextFileSync(new URL("./handler.ts", import.meta.url)).replace(/\r\n/g, "\n");
  const inl = (din: string, in_: string) => { if (src.split(din).length !== 2) throw new Error(`mutant: „${din.slice(0, 60)}” nu apare exact o dată`); return src.replace(din, () => in_); };
  const probe: Record<string, (h: Handler) => Promise<boolean>> = {
    cheiaScrisa: async (h) => (inserturiAlim((await trimiteCu(h, st(), { randCheie: null })).ops)[0]?.date as Record<string, unknown>)?.qr_cerere_id !== K2,
    cheieInvalida: async (h) => (await trimiteCu(h, st({ qr_cerere_id: "nu-e-uuid" }))).status !== 400,
    bonNouFaraCheie: async (h) => "qr_cerere_id" in ((inserturiAlim((await trimiteCu(h, st({ bon_mode: "creeaza_bon", total_litri_bon: 500 }), { randCheie: null })).ops)[0]?.date ?? {}) as Record<string, unknown>),
    dejaFaraInsert: async (h) => inserturiAlim((await trimiteCu(h, st(), { randCheie: RAND() })).ops).length > 0,
    // r2: refuzDupaCheie ar salva oricum răspunsul (recitire → „deja”), deci proba cere direct ca limita pe oră să NU fie citită
    dejaPesteLimita: async (h) => { const r = await trimiteCu(h, st(), { randCheie: RAND(), rateCount: 5 }); return r.status !== 200 || citireLimitaOra(r.ops); },
    altSofer: async (h) => (await trimiteCu(h, st(), { randCheie: RAND({ qr_sofer_id: 501 }) })).status !== 409,
    altBon: async (h) => (await trimiteCu(h, st(), { randCheie: RAND({ bon_comun_id: 77 }) })).status !== 409,
    altTronson: async (h) => (await trimiteCu(h, st({ tronson_id: 1002 }), { randCheie: RAND({ tronson_id: 1001 }) })).status !== 409,
    citirePicata: async (h) => (await trimiteCu(h, st(), { cautareEroare: true })).corp.necunoscut !== true,
    pinBlocatNecunoscut: async (h) => (await trimiteCu(h, st(), { esecuriPinUtilaj: 10, randCheie: RAND() })).corp.necunoscut !== true,
    alt23505: async (h) => (await trimiteCu(h, st(), { randCheie: null, insertAlimEroare: { code: "23505", message: 'duplicate key value violates unique constraint "logistica_alimentari_pkey"' }, randCheieDupaInsert: RAND() })).corp.deja === true,
    cursaDeja: async (h) => (await trimiteCu(h, st(), { randCheie: null, insertAlimEroare: DUP_CHEIE, randCheieDupaInsert: RAND() })).corp.deja !== true,
    insertNecunoscut: async (h) => (await trimiteCu(h, st(), { randCheie: null, insertAlimEroare: { code: "57014", message: "timeout" } })).corp.necunoscut !== true,
    bonCas: async (h) => !actualizariBon((await trimiteCu(h, st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND({ bon_comun_id: 77 }), bonRamasi: 3 })).ops)
      .every(o => o.filtre.some(f => f[1] === "status" && f[2] === "deschis")) ,
    bonCompletat: async (h) => actualizariBon((await trimiteCu(h, st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheie: RAND({ bon_comun_id: 77 }), bonRamasi: 3 })).ops).length !== 1,
    // r2: a doua cerere din cursă — refuzul bazat pe starea schimbată de prima = „deja” după recitire
    cursaBonInchis: async (h) => (await trimiteCu(h, st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonInchis: true })).corp.deja !== true,
    recitireRefuzPicata: async (h) => (await trimiteCu(h, st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, "eroare"], bonInchis: true })).corp.necunoscut !== true,
    cursaBonLitri: async (h) => (await trimiteCu(h, st({ bon_mode: "leaga_bon", bon_comun_id: 77 }), { randCheieSecventa: [null, RAND({ bon_comun_id: 77 })], bonRamasi: 20 })).corp.deja !== true,
    cursaLimitaOra: async (h) => (await trimiteCu(h, st(), { randCheieSecventa: [null, RAND()], rateCount: 5 })).corp.deja !== true,
    cursaTronsonBD: async (h) => (await trimiteCu(h, st({ tronson_id: 1001 }), { randCheieSecventa: [null, RAND({ tronson_id: 1001 })], insertAlimEroare: TR_BD })).corp.deja !== true,
    pozaNuEIdentitate: async (h) => { const r = await trimiteCu(h, st({ foto_base64: POZA2 }), { randCheie: RAND() }); return r.corp.deja !== true || r.uploaduri.length > 0; },
  };
  const mutanti: Array<[string, string, string]> = [
    ["cheia nu se scrie la INSERT", inl("  if (cheieStatie) insertData.qr_cerere_id = cheieStatie;\n", ""), "cheiaScrisa"],
    ["cheia nevalidată (orice text)", inl('if (typeof qr_cerere_id !== "string" || !RE_UUID.test(qr_cerere_id)) {', 'if (typeof qr_cerere_id !== "string") {'), "cheieInvalida"],
    ["cheia și la bon comun nou", inl('(mode === "individual" || mode === "leaga_bon")', '(mode !== "")'), "bonNouFaraCheie"],
    ["rândul găsit ignorat (insert orb)", inl("  if (cheieStatie && existentaStatie) return await raspunsCerereExistenta(existentaStatie, \"retrimitere\");\n", ""), "dejaFaraInsert"],
    ["„deja” consumă limita pe oră", inl("    existentaStatie = r.ex;\n    cerereSalvata = !!r.ex;\n", "    existentaStatie = r.ex;\n"), "dejaPesteLimita"],
    ["comparația fără șofer", inl("nrSauNull(ex.qr_sofer_id) === nrSauNull(sofer.employee_id) && ", ""), "altSofer"],
    ["comparația fără bon (individual)", inl('if (mode === "individual") return ex.bon_comun_id == null ? "aceeasi" : "alta";', 'if (mode === "individual") return "aceeasi";'), "altBon"],
    ["comparația fără tronson", inl("&& nrSauNull(ex.tronson_id) === tronson.id ", ""), "altTronson"],
    ["citirea picată = nesalvată", inl("    if (r.eroare) return await necunoscutCheie(\"cautarea cererii\");\n", ""), "citirePicata"],
    // r2 (jak #1554 r1 P2 + decizia pozelor)
    ["refuzul fără recitirea cheii", inl("    if (!cheieStatie) return await refuz();\n", "    return await refuz();\n"), "cursaBonInchis"],
    ["recitirea picată = cheie liberă", inl("    if (r.eroare) return await necunoscutCheie(`recitirea inaintea refuzului (${ce})`);\n", ""), "recitireRefuzPicata"],
    ["„litri insuficienți” ocolește recitirea", inl("if (cantitate > ramasi + 0.5) return await refuzBon(400, `Bonul mai are doar ${ramasi}L",
      "if (cantitate > ramasi + 0.5) return new Response(JSON.stringify({ error: \"x\" }), { status: 400 }); if (cantitate > ramasi + 0.5) return await refuzBon(400, `Bonul mai are doar ${ramasi}L"), "cursaBonLitri"],
    ["429 ocolește recitirea", inl("  if (!rl.ok) {\n    return await refuzDupaCheie(async () => {", "  if (!rl.ok) {\n    return await (async (f: () => Promise<Response>, _c: string) => await f())(async () => {"), "cursaLimitaOra"],
    ["garda BD (23514) ocolește recitirea", inl("    if (cheieStatie && !codBonNou) {", "    if (false) {"), "cursaTronsonBD"],
    ["poza intră în identitatea cererii", inl("  if (cheieStatie && existentaStatie) return await raspunsCerereExistenta(existentaStatie, \"retrimitere\");",
      "  if (cheieStatie && existentaStatie && !foto_base64) return await raspunsCerereExistenta(existentaStatie, \"retrimitere\");"), "pozaNuEIdentitate"],
    ["reconcilierea doar la rezervor", inl("|| cheieStatie != null;", "|| false;"), "pinBlocatNecunoscut"],
    ["orice 23505 = cheia", inl('.includes(`"${INDEX_CHEIE_CERERE}"`)', '.includes("duplicate key")'), "alt23505"],
    ["23505 pe cheie tratat ca eroare", inl('alimErr && cheieStatie && alimErr.code === "23505"', 'alimErr && cheieStatie && alimErr.code === "x23505"'), "cursaDeja"],
    ["eroarea INSERT-ului cu cheia = refuz sigur", inl("  if ((alimErr || !alim) && cheieStatie) {", "  if ((alimErr || !alim) && cheieStatie && false) {"), "insertNecunoscut"],
    ["închiderea bonului fără CAS la reluare", inl("if (ex.bon_comun_id) await inchideBonDacaGol(Number(ex.bon_comun_id), true);", "if (ex.bon_comun_id) await inchideBonDacaGol(Number(ex.bon_comun_id), false);"), "bonCas"],
    ["reluarea nu completează închiderea", inl("    if (ex.bon_comun_id) await inchideBonDacaGol(Number(ex.bon_comun_id), true);\n", ""), "bonCompletat"],
  ];
  const incarca = async (text: string) => {
    const f = new URL(`./.mutant_v13_${crypto.randomUUID().slice(0, 8)}.ts`, import.meta.url);
    Deno.writeTextFileSync(f, text);
    try { return (await import(f.href)).handler as Handler; } finally { Deno.removeSync(f); }
  };
  const martor = await incarca(src);
  for (const [nume, proba] of Object.entries(probe)) assertEquals(await proba(martor), false, `martorul are abatere pe ${nume}`);
  const prinsi: string[] = [];
  for (const [nume, text, proba] of mutanti) {
    assert(text !== src, `${nume}: mutantul nu s-a aplicat`);
    let prins: boolean;
    try { prins = await probe[proba](await incarca(text)); }
    catch (e) { throw new Error(`${nume}: probă INVALIDĂ (eroare la încărcare / rulare): ${e}`); }
    assert(prins, `${nume}: NEPRINS pe proba ${proba}`);
    prinsi.push(nume);
  }
  assertEquals(prinsi.length, 21);
} });
