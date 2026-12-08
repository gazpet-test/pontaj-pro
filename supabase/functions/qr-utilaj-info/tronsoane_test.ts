// deno test --node-modules-dir=none supabase/functions/qr-utilaj-info/tronsoane_test.ts
// Valorile așteptate sunt scrise de mână (L25), din contractul RPC-ului fn_qr_tronsoane (20270213a).
import { assertEquals } from "jsr:@std/assert@1";
import { tronsoanePeSantier } from "./tronsoane.ts";

const R = [
  { site_id: 4, tronson_id: 1001, cod: "T1", denumire: "Tronson unu", ordine: 1, ultim: false },
  { site_id: 4, tronson_id: 1002, cod: "T2", denumire: null, ordine: 2, ultim: true },
  { site_id: 4, tronson_id: 1003, cod: "T3", denumire: "Tronson trei", ordine: 3, ultim: false },
  { site_id: 7, tronson_id: 1005, cod: "A", denumire: "Alfa", ordine: 0, ultim: false },
  { site_id: 7, tronson_id: 1006, cod: "B", denumire: "Beta", ordine: 0, ultim: false },
];

Deno.test("șantier cu tronsoane = listă în ordinea RPC-ului + ultimul tronson; fără tronsoane = fără câmp", () => {
  const m = tronsoanePeSantier([4, 7, 9], R, false);
  assertEquals(m.get(4), { stare: "lista", lista: [{ id: 1001, cod: "T1", denumire: "Tronson unu" }, { id: 1002, cod: "T2", denumire: null }, { id: 1003, cod: "T3", denumire: "Tronson trei" }], ultim: 1002 });
  assertEquals(m.get(7), { stare: "lista", lista: [{ id: 1005, cod: "A", denumire: "Alfa" }, { id: 1006, cod: "B", denumire: "Beta" }], ultim: null });
  assertEquals(m.get(9), { stare: "fara" });
});

Deno.test("lista picată sau cu formă greșită = necunoscut pe toate șantierele (nu „fără tronsoane”)", () => {
  const rele: Array<[unknown, boolean]> = [
    [null, true], [R, true], [undefined, false], [{ x: 1 }, false],
    [[{ ...R[0], tronson_id: "1001" }], false],          // id text
    [[{ ...R[0], tronson_id: 0 }], false],               // id nepozitiv
    [[{ ...R[0], cod: null }], false],                   // cod lipsă
    [[{ ...R[0], ultim: "da" }], false],                 // ultim nu e boolean
    [[R[0], R[0]], false],                               // același tronson de două ori pe același șantier
    [[{ ...R[0], ultim: true }, R[1]], false],           // două „ultim” pe același șantier
  ];
  for (const [rand, err] of rele) {
    const m = tronsoanePeSantier([4, 9], rand, err);
    assertEquals([m.get(4), m.get(9)], [{ stare: "necunoscut" }, { stare: "necunoscut" }]);
  }
});

Deno.test("lista care atinge plafonul serverului (1000) = necunoscut (poate fi trunchiată)", () => {
  const mult = Array.from({ length: 1000 }, (_, i) => ({ site_id: 5000 + Math.floor(i / 2), tronson_id: 20000 + i, cod: `X${i}`, denumire: null, ordine: 0, ultim: false }));
  assertEquals(tronsoanePeSantier([4], [...R, ...mult].slice(0, 1000), false).get(4), { stare: "necunoscut" });
  assertEquals(tronsoanePeSantier([4], [...R, ...mult].slice(0, 999), false).get(4)?.stare, "lista");
});

Deno.test("listă goală, fără eroare = niciun șantier cu tronsoane; UN singur rând pe șantier (contractul e 0 sau >= 2) = necunoscut (r2)", () => {
  assertEquals(tronsoanePeSantier([4], [], false).get(4), { stare: "fara" });
  assertEquals(tronsoanePeSantier([4, 7], [R[0], R[3], R[4]], false).get(4), { stare: "necunoscut" });
  assertEquals(tronsoanePeSantier([4, 7], [R[0], R[3], R[4]], false).get(7)?.stare, "lista");
});
