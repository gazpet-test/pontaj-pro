// Bug hunt 09.12.2026, #4 — confirmarea facturii de producție (Magazie → Producție → factură citită cu AI).
// Înainte: materialul existent se alegea cu `ilike(denumire).limit(1)` — primul rând cu denumirea asemănătoare, fără verificarea
// UM-ului, deci o factură în metri se putea aduna peste aceeași denumire ținută în kilograme (și se recalcula costul mediu).
// Acum, ÎNAINTEA oricărei scrieri, se construiește planul complet:
//   * fiecare linie de stoc are descriere, UM, cantitate număr > 0 (virgulă / punct zecimal, „1.000” ambiguu = refuz) și preț gol
//     sau număr > 0 — o linie de stoc invalidă oprește confirmarea (înainte era sărită tacit: L12);
//   * materialul existent = potrivire EXACTĂ pe denumirea canonică (fără diferență de litere mari/mici și de spații multiple);
//     două materiale cu aceeași denumire canonică = ambiguu → refuz; UM diferit de al materialului = refuz;
//   * liniile cu aceeași denumire în aceeași factură trebuie să aibă același UM (altfel refuz).
// Linia „serviciu” (nebifată) nu intră în stoc, ca înainte.
import { normalizeazaNumar } from './eipIntrareLogica.js'
import { eroareCantitateIntrare } from './magazieIntrareStoc.js'
import { paginareKeyset } from './hrDeciziiUtil.js'

export const canonDenumire = s => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('ro-RO')
// UM: litere mici, fără spații și puncte („Buc.” = „buc”); alte sinonime (m / ml / metri) NU se ghicesc.
export const canonUm = s => String(s ?? '').normalize('NFC').trim().toLocaleLowerCase('ro-RO').replace(/[\s.]+/g, '')

// Model ILIKE care prinde TOATE formele cu aceeași denumire canonică: cuvintele cu metacaracterele \ % _ escapate, legate cu %
// și încadrate de % (r2, Jakarinos: spațiile de la margini / multiple din BD — „ Tabla ” trebuie găsită pentru „tabla”).
// Prinde și denumiri mai lungi; potrivirea EXACTĂ se face apoi în client (PostgREST mai tratează și `*` ca %).
export const modelIlike = canon => '%' + canon.split(' ').map(w => w.replace(/[\\%_]/g, c => '\\' + c)).join('%') + '%'

const gol = v => v == null || String(v).trim() === ''

// linii: ex.linii din modal. cauta(model) → Promise<{ data, error }> cu TOATE rândurile productie_materiale care potrivesc
// modelul (apelantul citește complet, keyset), { id, denumire, um, cantitate, cost_mediu }.
// Întoarce { ok:true, plan:[{ nr, linie, denumire, canon, um, cant, pret, material|null }] } sau { ok:false, eroare }.
export async function planFactura(linii, cauta) {
  const deStoc = []
  for (let i = 0; i < (linii || []).length; i++) {
    const l = linii[i], nr = i + 1
    if (l?.este_serviciu) continue
    const denumire = String(l?.descriere ?? '').trim()
    if (!denumire) return { ok: false, eroare: `Linia ${nr}: completează descrierea (sau debifează-o dacă e serviciu / șterge-o).` }
    if (gol(l.um)) return { ok: false, eroare: `Linia ${nr} („${denumire}”): completează UM-ul.` }
    const eCant = eroareCantitateIntrare(l.cantitate)
    if (eCant) return { ok: false, eroare: `Linia ${nr} („${denumire}”): ${eCant}` }
    let pret = null
    if (!gol(l.pret_unitar)) {
      if (eroareCantitateIntrare(l.pret_unitar)) return { ok: false, eroare: `Linia ${nr} („${denumire}”): prețul unitar nu e un număr valid mai mare ca 0 (lasă-l gol dacă lipsește; pentru zecimale folosește virgula, fără separator de mii).` }
      pret = normalizeazaNumar(l.pret_unitar)
    }
    deStoc.push({ nr, linie: l, denumire, canon: canonDenumire(denumire), um: String(l.um).trim(), cant: normalizeazaNumar(l.cantitate), pret })
  }
  // aceeași denumire în factură = același UM
  const umPeNume = new Map()
  for (const p of deStoc) {
    const u = canonUm(p.um), prima = umPeNume.get(p.canon)
    if (prima && prima.u !== u) return { ok: false, eroare: `Liniile ${prima.nr} și ${p.nr} („${p.denumire}”) au UM diferite (${prima.um} / ${p.um}). Corectează înainte de confirmare.` }
    if (!prima) umPeNume.set(p.canon, { u, um: p.um, nr: p.nr })
  }
  // materialul existent, pe fiecare denumire distinctă
  const materialPeNume = new Map()
  for (const canon of umPeNume.keys()) {
    const r = await cauta(modelIlike(canon))
    if (r?.error) throw new Error('Nu am putut verifica stocul de materii prime: ' + (r.error.message || 'eroare') + '. Nimic nu a fost scris.')
    if (!Array.isArray(r?.data)) throw new Error('Nu am putut verifica stocul de materii prime (răspuns incomplet). Nimic nu a fost scris.')
    const randuri = r.data
    const exacte = randuri.filter(m => canonDenumire(m.denumire) === canon)
    if (exacte.length > 1) return { ok: false, eroare: `În stoc există ${exacte.length} materiale cu denumirea „${exacte[0].denumire}” (id ${exacte.map(m => m.id).join(', ')}); nu știu la care să adaug. Unifică-le sau redenumește linia.` }
    const m = exacte[0] || null
    if (m) {
      const { u, um, nr } = umPeNume.get(canon)
      if (canonUm(m.um) !== u) return { ok: false, eroare: `Linia ${nr} („${m.denumire}”): factura are UM „${um}”, iar în stoc materialul e ținut în „${m.um || '—'}”. Nu se adună cantități cu UM diferite: corectează UM-ul sau denumirea liniei.` }
    }
    materialPeNume.set(canon, m)
  }
  return { ok: true, plan: deStoc.map(p => ({ ...p, material: materialPeNume.get(p.canon) })) }
}

// Candidații pentru planFactura: TOATE materialele care potrivesc modelul, keyset pe id până la pagina GOALĂ ([]).
// r3 (Jakarinos): o pagină fără listă (data lipsă / nu e tablou) NU încheie citirea — e eroare (L18 / L23), altfel o listă
// incompletă ar ascunde un duplicat sau ar crea un material nou. Întoarce { data, error } cum cere planFactura.
export async function cautaMaterialeComplet(db, model, pas = 1000) {
  try {
    const data = await paginareKeyset(async (ultim, n) => {
      let q = db.from('productie_materiale').select('id, denumire, um, cantitate, cost_mediu')
        .ilike('denumire', model).order('id', { ascending: true }).limit(n)
      if (ultim != null) q = q.gt('id', ultim)
      const r = await q
      if (!r?.error && !Array.isArray(r?.data)) return { data: null, error: new Error('pagină de materiale fără listă (citire incompletă)') }
      return r
    }, pas)
    return { data, error: null }
  } catch (e) { return { data: null, error: e } }
}

// UPDATE-ul de stoc al unui material existent, condiționat (CAS, L01) pe TOT ce a decis planul: cantitate, cost, UM, denumire.
// r2 (Jakarinos): fără UM / denumire în condiție, o schimbare de UM între plan și scriere ar fi adunat kilograme peste metri.
// m = materialul citit (sau starea lui după o linie anterioară din aceeași factură); nou = { cantitate, cost_mediu }.
// Întoarce promisiunea { data, error } (data = rândurile atinse; 0 = conflict).
export function actualizeazaStocCas(db, m, nou, acum = new Date().toISOString()) {
  let q = db.from('productie_materiale').update({ ...nou, updated_at: acum }).eq('id', m.id)
  for (const c of ['cantitate', 'cost_mediu', 'um', 'denumire']) q = m[c] == null ? q.is(c, null) : q.eq(c, m[c])
  return q.select('id')
}

// Cost mediu ponderat după o intrare — EXACT formula de dinainte (neschimbată de #4; costul vechi necunoscut tratat ca 0
// e o constatare separată, de tip #22, listată în raport).
export function costMediuDupaIntrare(cantVeche, costVechi, cant, pret) {
  const cv = Number(cantVeche), cTot = cv + cant
  const vNou = pret || 0
  const cost = cTot > 0 && vNou > 0 ? ((Number(costVechi) || 0) * cv + vNou * cant) / cTot : (costVechi ?? (vNou || null))
  return { cantitate: cTot, cost_mediu: cost }
}
