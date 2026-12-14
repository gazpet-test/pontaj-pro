// ════════════════════════════════════════════════════════════════
// graficMotor/momente.js — regula UNICĂ prin care indexurile CPM (es / ef / ls / lf) devin date și momente (dată + oră).
// Folosită de calculeazaGrafic (index.js) și de verificarea exportului MS Project (excelMSProject.js), ca exportul să
// compare pozițiile salvate cu EXACT aceeași regulă cu care le-a produs motorul (L19; r2 Jak P1 nr. 2). Mutată din index.js
// fără nicio schimbare de comportament.
// ════════════════════════════════════════════════════════════════

// Datele unei poziții din indexurile ei (aceeași convenție ca în cpm.py din testul Jilava):
// activitate cu durată → start = ziua ES, final = ziua EF−1; jalon → sfârșitul zilei ES−1 (sau ziua 0 la ES = 0).
export function dateDinIndex(axa, s, f) {
  if (f > s) return { start: axa.zi(s), final: axa.zi(f - 1), jalon: false }
  const d = s > 0 ? axa.zi(s - 1) : axa.zi(0)
  return { start: d, final: d, jalon: true, la_sfarsitul_zilei: s > 0 }
}

// pozitii: [{ cod, parinte, rezumat, jalon, durata, es, ef, ls, lf }] → Map cod → { start, final, ls_data, lf_data,
// start_moment, final_moment, ls_moment, lf_moment }.
// Momentele, ca în MS Project: activitatea 08:00 → 17:00; jalonul la 17:00 în ziua ES−1 (08:00 la ES = 0).
// Rezumatul ia cel mai devreme început și cel mai târziu sfârșit al copiilor, deci un rezumat care începe cu un jalon
// începe în ziua jalonului (verificat cu planificatorul MPXJ pe graficul Y: 6.2, 7.2) — nu în ziua ES.
// Aceeași regulă și pentru datele târzii (LS/LF), ca ES și LS ale aceluiași rezumat să rămână coerente (r1 Jak P2).
// Structură invalidă (părinte lipsă, cerc, rezumat fără copii) = aruncă: nu se dau date pentru o ierarhie pe care motorul n-ar fi calculat-o.
export function dateSiMomente(axa, pozitii) {
  const dupaCod = new Map(pozitii.map(p => [p.cod, p]))
  const out = new Map()
  const moment = (data, idx, sf) => `${data}T${sf && idx > 0 ? '17:00:00' : '08:00:00'}`
  for (const p of pozitii) {
    const e = dateDinIndex(axa, p.es, p.ef), l = dateDinIndex(axa, p.ls, p.lf)
    const r = { start: e.start, final: e.final, ls_data: l.start, lf_data: l.final }
    if (!p.rezumat) {
      const sf = p.jalon || p.durata === 0
      r.start_moment = moment(r.start, p.es, sf)
      r.final_moment = sf ? r.start_moment : `${r.final}T17:00:00`
      r.ls_moment = moment(r.ls_data, p.ls, sf)
      r.lf_moment = sf ? r.ls_moment : `${r.lf_data}T17:00:00`
    }
    out.set(p.cod, r)
  }
  const adancime = (p) => {
    let k = 0, q = p
    while (q.parinte) {
      q = dupaCod.get(q.parinte)
      if (!q || ++k > pozitii.length) throw new Error(`${p.cod}: ierarhie invalidă (părinte lipsă sau circular)`)
    }
    return k
  }
  const copii = new Map()
  for (const p of pozitii) if (p.parinte) { if (!copii.has(p.parinte)) copii.set(p.parinte, []); copii.get(p.parinte).push(p.cod) }
  // rezumatele de jos în sus (un rezumat după toți copiii lui); la aceeași adâncime ordinea nu schimbă rezultatul
  const rezumate = pozitii.map((p, i) => ({ p, i })).filter(x => x.p.rezumat).map(x => ({ ...x, a: adancime(x.p) }))
    .sort((x, y) => y.a - x.a || x.i - y.i)
  for (const { p } of rezumate) {
    const cs = (copii.get(p.cod) || []).map(c => out.get(c))
    if (!cs.length) throw new Error(`${p.cod}: rezumat fără activități în el`)
    const r = out.get(p.cod)
    r.start_moment = cs.map(c => c.start_moment).sort()[0]
    r.final_moment = cs.map(c => c.final_moment).sort().at(-1)
    r.ls_moment = cs.map(c => c.ls_moment).sort()[0]
    r.lf_moment = cs.map(c => c.lf_moment).sort().at(-1)
    r.start = r.start_moment.slice(0, 10); r.final = r.final_moment.slice(0, 10)
    r.ls_data = r.ls_moment.slice(0, 10); r.lf_data = r.lf_moment.slice(0, 10)
  }
  return out
}
