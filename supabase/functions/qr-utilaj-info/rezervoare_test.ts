// deno test --node-modules-dir=none supabase/functions/qr-utilaj-info/rezervoare_test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { rezervorPeSantier } from "./rezervoare.ts";

const R = [
  { rezervor_id: 1, site_id: 4, nume: "REZ_T_1" },
  { rezervor_id: 5, site_id: 9, nume: "REZ_T_5" },
  { rezervor_id: 6, site_id: 9, nume: "REZ_T_6" },
];

Deno.test("un rezervor = buton; niciunul = fără buton; două = refuz clar", () => {
  const m = rezervorPeSantier([4, 7, 9], R, false);
  assertEquals(m.get(4), { stare: "unul", id: 1, nume: "REZ_T_1" });
  assertEquals(m.get(7), { stare: "niciunul" });
  assertEquals(m.get(9), { stare: "mai_multe", numar: 2 });
});

Deno.test("lista picată sau cu formă greșită = necunoscut pe toate șantierele (nu „niciunul”)", () => {
  for (const [rand, err] of [[null, true], [R, true], [undefined, false], [{ x: 1 }, false], [[{ rezervor_id: "1", site_id: 4, nume: "X" }], false]] as const) {
    const m = rezervorPeSantier([4, 7], rand, err);
    assertEquals([m.get(4), m.get(7)], [{ stare: "necunoscut" }, { stare: "necunoscut" }]);
  }
});

Deno.test("lista care atinge plafonul serverului (1000) = necunoscut (poate fi trunchiată)", () => {
  const mult = Array.from({ length: 1000 }, (_, i) => ({ rezervor_id: i + 10, site_id: 1000 + i, nume: `R${i}` }));
  assertEquals(rezervorPeSantier([4], [R[0], ...mult].slice(0, 1000), false).get(4), { stare: "necunoscut" });
  assertEquals(rezervorPeSantier([4], [R[0], ...mult].slice(0, 999), false).get(4), { stare: "unul", id: 1, nume: "REZ_T_1" });
});

Deno.test("listă goală, fără eroare = niciun rezervor legat", () => {
  assertEquals(rezervorPeSantier([4], [], false).get(4), { stare: "niciunul" });
});
