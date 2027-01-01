// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/jurnalOferta.js — legarea jurnalului de șantier (jurnalSantier.js) de ofertă (ofertaDoclib.js) și comparația pe articol
// la o dată aleasă: lucrat (jurnal) / decontat (situațiile F3, parsareSituatie.js) / revizuit (ofertă + NR + NCS). Funcții pure, fără BD.
//
// LEGAREA (nimic legat prin ghicire, L11):
//   deviz: codul scris în stadiu (BJ0203 …) dacă există în ofertă, altfel obiect + capitol („4.1.2/1”, unic în obiect); obiectul și
//          capitolul, când există în ambele, TREBUIE să fie aceleași — altfel tot stadiul e „de verificat”.
//   rând:  (1) poziția în stadiu = nr-ul articolului în deviz ȘI același cod → „pozitie”;
//          (2) altfel același cod + aceeași cantitate de ofertă, UNICĂ printre articolele nelegate ale devizului → „cod_cantitate”;
//          (3) altfel „de_verificat”, cu motivul. UM diferit (după um.js) = „de_verificat” indiferent de pas. Un articol al ofertei se leagă
//          cel mult de un rând de jurnal (pașii (1) pe tot devizul înaintea pașilor (2)).
//   cheia = cea a ofertei (cheieClient, oglinda fn_rest_decontat_cheie).
// COMPARAȚIA (pe articolul ofertei):
//   lucrat   = suma zilelor ≤ data din rândul de jurnal legat; fără rând legat = NECUNOSCUT (null), nu 0 (L18);
//   decontat = suma cantităților liniilor de situație legate (aceeași cheie; nr decide doar când codul se repetă), din lunile încheiate
//              până la data aleasă (luna situației se consideră decontată la ultima ei zi); linie fără lună / an = incertă;
//   revizuit = cantitatea ofertei + NR (cu minus) + NCS; sursa: `modificari` din ERP (semnate, ca în BD) când sunt date, altfel coloanele
//              jurnalului (NR scris pozitiv → se scade); ambele surse, când diferă = avertisment pe articol;
//   nefacturat = max(0, min(lucrat, revizuit) − decontat), în cantitate și în lei la prețul unitar al ofertei (cheltuieli directe,
//              fără indirecte și profit — factorul devizului e dat separat);
//   „renunțat prin act, apare lucrat” = revizuit ≤ 0 prin NR și lucrat > 0: listă separată, NICIODATĂ la de facturat;
//   separat: decontat peste lucrat, lucrat peste revizuit; totaluri pe tronson (obiect) și pe tipul lucrării (numele devizului fără
//   capitol și fără identificatorii locului).
// ═══════════════════════════════════════════════════════════════════════════
import { cheieClient, parteCheie } from './potrivire.js'
import { acelasiUm } from './um.js'
import { norm } from '../lib/diacritice.js'

export const NIVELURI_LEGARE = ['pozitie', 'cod_cantitate', 'de_verificat']
/** toleranța pe cantități (3 zecimale, ca în fișiere) */
export const TOL_CANTITATE = 0.0005
const rot3 = x => Math.round(x * 1000) / 1000
const rot2 = x => Math.round(x * 100) / 100

/** codul pentru comparația jurnal ↔ ofertă: cheia (parteCheie) fără spații și fără „%” (calibrat: jurnalul scrie uneori simbolul fără „%”) */
export const codComparabil = s => parteCheie(s).replace(/[ %]/g, '')
/** numărul obiectului: „0001” / „1 TRONSON 1” → 1; altfel null */
export const numarObiect = s => { const m = String(s ?? '').trim().match(/^0*(\d+)(?=\D|$)/); return m ? Number(m[1]) : null }

/**
 * tipul lucrării din numele devizului / stadiului: fără capitol („4.1.1/2”), tăiat la primul cuvânt cu cifre (TD18, tr.12, SR3, DC58)
 * și fără „tr.” / „tronson” rămase la final: „4.1.1/2 Subtraversare apa TA1 P. Zegaia” → „Subtraversare apa”.
 */
export function tipLucrare(numeDeviz) {
  // capitolul, oricum ar fi scris („4.1.1/2”, „4.1.20 /1”, „4 2.12 /5”) = cifrele, punctele, „/” și spațiile de la început
  let s = String(numeDeviz ?? '').replace(/\s+/g, ' ').trim().replace(/^[A-Z]{2}\d{4} /, '').replace(/^[\d./ ]+/, '')
  const cuv = s.split(' ')
  const i = cuv.findIndex(w => /\d/.test(w))
  s = (i < 0 ? cuv : cuv.slice(0, i)).join(' ').replace(/[ -]*(?:\btr\.?|\btronson)$/i, '').replace(/[ ,;:-]+$/, '').trim()
  return s || '(fără nume)'
}
const cheieTip = s => norm(s)

/** indexul ofertelor: pe codul devizului (unic) și pe (obiect, capitol); dublurile de cod = problemă, devizul nu se folosește */
export function indexOferte(oferte) {
  const peCod = new Map(), dubluri = new Set(), peCapitol = new Map(), probleme = []
  for (const o of oferte || []) {
    const k = parteCheie(o.deviz_cod)
    if (peCod.has(k)) { dubluri.add(k); probleme.push({ motiv: `devizul ${o.deviz_cod} apare în două fișiere de ofertă (${peCod.get(k).fisier || '?'} și ${o.fisier || '?'}) — nu se folosește până nu rămâne unul` }) }
    else peCod.set(k, o)
  }
  for (const k of dubluri) peCod.delete(k)
  for (const o of peCod.values()) {
    if (!o.capitol) continue
    const k = `${numarObiect(o.obiect_cod)}|${o.capitol}`
    if (!peCapitol.has(k)) peCapitol.set(k, [])
    peCapitol.get(k).push(o)
  }
  return { peCod, peCapitol, dubluri, probleme }
}

/** devizul ofertei pentru un stadiu din jurnal → { oferta, nivel: 'cod' | 'capitol' } sau { motiv } */
export function devizPentruStadiu(g, idx) {
  if (g.deviz_cod) {
    const k = parteCheie(g.deviz_cod)
    if (idx.dubluri.has(k)) return { motiv: `devizul ${g.deviz_cod} e de două ori în ofertă` }
    const o = idx.peCod.get(k)
    if (o) {
      const on = numarObiect(o.obiect_cod)
      if (g.obiect_nr != null && on != null && on !== g.obiect_nr) return { motiv: `stadiul are devizul ${g.deviz_cod}, dar obiectul din jurnal (${g.obiect_nr}) ≠ obiectul devizului în ofertă (${on})` }
      if (g.capitol && o.capitol && g.capitol !== o.capitol) return { motiv: `stadiul are devizul ${g.deviz_cod}, dar capitolul din jurnal (${g.capitol}) ≠ capitolul devizului în ofertă (${o.capitol})` }
      return { oferta: o, nivel: 'cod' }
    }
    if (!g.capitol) return { motiv: `devizul ${g.deviz_cod} nu există în ofertă` }
  }
  if (g.obiect_nr == null) return { motiv: 'stadiul nu are obiect cu număr' }
  if (!g.capitol) return { motiv: `stadiul „${String(g.stadiu_text || '').slice(0, 50)}” nu începe cu un capitol (ex. „4.1.2/1”) și nu are codul devizului` }
  const c = idx.peCapitol.get(`${g.obiect_nr}|${g.capitol}`) || []
  if (c.length === 1) return { oferta: c[0], nivel: 'capitol' }
  if (c.length === 0) return { motiv: `niciun deviz al ofertei pe obiectul ${g.obiect_nr} cu capitolul ${g.capitol}${g.deviz_cod ? ` (codul scris, ${g.deviz_cod}, nu există în ofertă)` : ''}` }
  return { motiv: `${c.length} devize ale ofertei pe obiectul ${g.obiect_nr} cu capitolul ${g.capitol} (${c.map(o => o.deviz_cod).join(', ')})` }
}

/**
 * legaJurnalOferta(jurnal, oferte) → { articole: [{ ...articolJurnal, legatura: { nivel, cheie, deviz_cod, nr, motiv, avertisment } }],
 *   stadii: [{ ...grup, deviz_cod_oferta, nivel, motiv }], oferta_fara_jurnal: [cheie], devize_fara_jurnal: [deviz_cod], probleme, rezumat }
 */
export function legaJurnalOferta(jurnal, oferte) {
  const idx = indexOferte(oferte)
  const probleme = [...idx.probleme]
  const peGrup = new Map()
  for (const a of jurnal?.articole || []) {
    if (!peGrup.has(a.grup)) peGrup.set(a.grup, [])
    peGrup.get(a.grup).push(a)
  }
  const rezultat = new Map() // articolul jurnalului → legătura
  const stadii = []
  const folositeDeviz = new Map() // deviz_cod → stadiul care l-a luat (un deviz, un stadiu)
  const legateOferta = new Set()
  for (const g of jurnal?.grupuri || []) {
    const arts = peGrup.get(g.id) || []
    const d = devizPentruStadiu(g, idx)
    let motivStadiu = d.motiv || null
    if (d.oferta) {
      const k = parteCheie(d.oferta.deviz_cod)
      if (folositeDeviz.has(k)) motivStadiu = `devizul ${d.oferta.deviz_cod} a fost deja legat de stadiul de la rândul ${folositeDeviz.get(k)} — două stadii pe același deviz nu se leagă`
      else folositeDeviz.set(k, g.rand)
    }
    stadii.push({ ...g, deviz_cod_oferta: motivStadiu ? null : d.oferta.deviz_cod, nivel: motivStadiu ? 'de_verificat' : d.nivel, motiv: motivStadiu })
    if (motivStadiu) { for (const a of arts) rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: `stadiul: ${motivStadiu}` }); continue }
    const O = d.oferta.articole
    const luate = new Set()
    const um = (a, o) => (acelasiUm(a.um, o.um) ? null : `UM diferit: jurnal „${a.um}”, ofertă „${o.um}”`)
    // (1) poziția + codul, pe tot devizul
    for (const a of arts) {
      if (a.context_incert) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: 'articolul nu are obiect / stadiu sigur în jurnal' }); continue }
      const o = O.find(x => Number(x.nr) === a.pozitie)
      if (o && codComparabil(o.cod) === codComparabil(a.cod) && !luate.has(o)) {
        const mu = um(a, o)
        if (mu) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: `poziția ${a.pozitie} are codul ${o.cod}, dar ${mu}` }); luate.add(o); continue }
        luate.add(o)
        rezultat.set(a, { nivel: 'pozitie', cheie: o.cheie, deviz_cod: o.deviz_cod, nr: o.nr, oferta: o })
      }
    }
    // (2) cod + cantitate unică printre articolele nelegate
    for (const a of arts) {
      if (rezultat.has(a)) continue
      const cand = O.filter(x => !luate.has(x) && codComparabil(x.cod) === codComparabil(a.cod) && a.cantitate_oferta != null && x.cantitate != null && Math.abs(x.cantitate - a.cantitate_oferta) <= TOL_CANTITATE)
      if (cand.length === 1) {
        const o = cand[0], mu = um(a, o)
        if (mu) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: `cod + cantitate duc la articolul ${o.nr}, dar ${mu}` }); continue }
        luate.add(o)
        rezultat.set(a, { nivel: 'cod_cantitate', cheie: o.cheie, deviz_cod: o.deviz_cod, nr: o.nr, oferta: o, motiv: `poziția ${a.pozitie} din jurnal ≠ nr. ${o.nr} din ofertă` })
        continue
      }
      const laPoz = O.find(x => Number(x.nr) === a.pozitie)
      const deCe = cand.length > 1 ? `${cand.length} articole ale devizului au codul ${a.cod} și aceeași cantitate (${cand.map(x => x.nr).join(', ')})`
        : O.some(x => codComparabil(x.cod) === codComparabil(a.cod)) ? `codul ${a.cod} există în deviz, dar nu cu cantitatea ${a.cantitate_oferta ?? '—'} (sau articolul e deja legat)`
          : `codul ${a.cod} nu există în devizul ${d.oferta.deviz_cod}${laPoz ? ` (la poziția ${a.pozitie} oferta are ${laPoz.cod})` : ''}`
      rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: deCe })
    }
    for (const o of luate) legateOferta.add(o)
  }
  const articole = (jurnal?.articole || []).map(a => {
    const l = rezultat.get(a) || { nivel: 'de_verificat', cheie: null, motiv: 'articolul nu aparține niciunui stadiu' }
    const avertisment = l.oferta && a.cantitate_oferta != null && l.oferta.cantitate != null && Math.abs(l.oferta.cantitate - a.cantitate_oferta) > TOL_CANTITATE
      ? `cantitatea de ofertă din jurnal (${a.cantitate_oferta}) ≠ oferta (${l.oferta.cantitate})` : null
    const { oferta, ...fara } = l
    return { ...a, legatura: { ...fara, avertisment } }
  })
  const toateOferta = [...idx.peCod.values()].flatMap(o => o.articole)
  const devizeCuStadiu = new Set([...folositeDeviz.keys()])
  const rezumat = NIVELURI_LEGARE.reduce((o, n) => ({ ...o, [n]: articole.filter(a => a.legatura.nivel === n).length }), {})
  return {
    articole, stadii, probleme, rezumat,
    oferta_fara_jurnal: toateOferta.filter(o => !legateOferta.has(o)).map(o => o.cheie),
    devize_fara_jurnal: [...idx.peCod.values()].filter(o => !devizeCuStadiu.has(parteCheie(o.deviz_cod))).map(o => o.deviz_cod),
  }
}

/** ultima zi a lunii: (2026, 2) → '2026-02-28' (calendar, fără fus) */
export function sfarsitLuna(an, luna) {
  const d = new Date(Date.UTC(an, luna, 0))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
}

/**
 * comparaLaData({ oferte, legare, situatii, modificari, data }) → { data, articole, liste, totaluri, probleme, complet }
 *   oferte      = rezultatele ofertaDinRanduri / parseOfertaDoclib;
 *   legare      = rezultatul legaJurnalOferta;
 *   situatii    = rezultatele parseSituatieF3 (cu `devize[].luna / an / linii`), opțional cu `eticheta`;
 *   modificari  = null (revizuit din coloanele jurnalului) SAU [{ cheie | (obiect_cod, deviz_cod, cod, nr), cantitate (cu semn: NR −, NCS +),
 *                 tip: 'NR' | 'NCS' | 'AA' }] din ERP (tablou gol = ERP-ul spune că nu sunt modificări);
 *   data        = 'AAAA-LL-ZZ'.
 */
export function comparaLaData({ oferte, legare, situatii = [], modificari = null, data }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data || ''))) throw new Error('data comparației trebuie să fie AAAA-LL-ZZ')
  const probleme = [...(legare?.probleme || [])]
  const idx = indexOferte(oferte)
  const art = [...idx.peCod.values()].flatMap(o => o.articole.map(a => ({ a, o })))
  const peCheie = new Map(art.map(x => [x.a.cheie, x]))
  // cheia fără nr → articolele (nr decide doar când codul se repetă în deviz)
  const peCheie0 = new Map()
  for (const x of art) {
    const k = cheieClient(x.a.obiect_cod, x.a.deviz_cod, x.a.cod, null)
    if (!peCheie0.has(k)) peCheie0.set(k, [])
    peCheie0.get(k).push(x)
  }
  const gaseste = (obiect, deviz, cod, nr) => {
    const c = peCheie0.get(cheieClient(obiect, deviz, cod, null)) || []
    if (c.length === 1) return { x: c[0] }
    if (c.length > 1) { const n = c.filter(x => parteCheie(x.a.nr) === parteCheie(nr)); return n.length === 1 ? { x: n[0] } : { motiv: `codul ${cod} se repetă în devizul ${deviz} și nr-ul ${nr ?? '—'} nu decide` } }
    return { motiv: `articolul ${obiect}|${deviz}|${cod} nu există în ofertă` }
  }

  // jurnal: rândul legat → articol
  const jurnalPe = new Map()
  for (const j of legare?.articole || []) if (j.legatura?.cheie) jurnalPe.set(j.legatura.cheie, j)

  // decontat: liniile situațiilor din lunile încheiate până la data aleasă
  const dec = new Map(), decIncert = new Map(), decontat_nelegat = [], vazut = new Map()
  situatii.forEach((s, si) => {
    const et = s.eticheta || `situația ${si + 1}`
    for (const d of s.devize || []) {
      const kLuna = d.luna && d.an ? `${parteCheie(d.deviz_cod)}|${d.an}-${d.luna}` : null
      if (kLuna) {
        if (vazut.has(kLuna) && vazut.get(kLuna) !== si) probleme.push({ motiv: `devizul ${d.deviz_cod} pe luna ${d.luna}/${d.an} apare în două situații (${situatii[vazut.get(kLuna)].eticheta || `situația ${vazut.get(kLuna) + 1}`} și ${et}) — posibilă dublare; articolele lui sunt marcate incerte` })
        else vazut.set(kLuna, si)
      }
      const dubla = kLuna && vazut.get(kLuna) !== si
      for (const l of d.linii || []) {
        if (l.tip_rand && l.tip_rand !== 'articol') continue
        const g = gaseste(l.obiect_cod, l.deviz_cod, l.cod, l.nr)
        if (!g.x) { decontat_nelegat.push({ situatie: et, deviz_cod: l.deviz_cod, nr: l.nr, cod: l.cod, cantitate: l.cantitate, motiv: g.motiv }); continue }
        const k = g.x.a.cheie
        if (!acelasiUm(l.um, g.x.a.um)) { decontat_nelegat.push({ situatie: et, deviz_cod: l.deviz_cod, nr: l.nr, cod: l.cod, cantitate: l.cantitate, motiv: `UM diferit: situație „${l.um}”, ofertă „${g.x.a.um}”` }); continue }
        if (!d.luna || !d.an) { decIncert.set(k, [...(decIncert.get(k) || []), `${et}: devizul ${d.deviz_cod} fără lună / an`]); continue }
        if (sfarsitLuna(d.an, d.luna) > data) continue
        if (l.cantitate == null || !Number.isFinite(l.cantitate)) { decIncert.set(k, [...(decIncert.get(k) || []), `${et}: cantitate necitită`]); continue }
        if (dubla) decIncert.set(k, [...(decIncert.get(k) || []), `${et}: deviz pe aceeași lună în două situații`])
        dec.set(k, (dec.get(k) || 0) + l.cantitate)
      }
    }
  })
  if (decontat_nelegat.length) probleme.push({ motiv: `${decontat_nelegat.length} linii de situație nu au articol în ofertă — nu intră în decontat` })

  // modificări din ERP (NR / NCS / AA, cu semn)
  let mod = null
  const mod_nelegate = []
  if (Array.isArray(modificari)) {
    mod = new Map()
    for (const m of modificari) {
      const x = m.cheie ? peCheie.get(m.cheie) : gaseste(m.obiect_cod, m.deviz_cod, m.cod, m.nr).x
      if (!x || !Number.isFinite(m.cantitate)) { mod_nelegate.push(m); continue }
      const v = mod.get(x.a.cheie) || { nr: 0, ncs: 0, aa: 0 }
      const tip = String(m.tip || '').toUpperCase()
      if (tip === 'NR') v.nr += m.cantitate; else if (tip === 'NCS') v.ncs += m.cantitate; else v.aa += m.cantitate
      mod.set(x.a.cheie, v)
    }
    if (mod_nelegate.length) probleme.push({ motiv: `${mod_nelegate.length} modificări (NR / NCS / AA) nu au articol în ofertă sau nu au cantitate — revizuitul lor e necunoscut` })
  }

  const articole = art.map(({ a, o }) => {
    const j = jurnalPe.get(a.cheie)
    const r = {
      cheie: a.cheie, obiect_cod: a.obiect_cod, obiect_nume: a.obiect_nume, deviz_cod: a.deviz_cod, deviz_nume: a.deviz_nume,
      tip_lucrare: tipLucrare(a.deviz_nume), nr: a.nr, cod: a.cod, denumire: a.denumire, um: a.um, pret_unitar: a.pret_unitar,
      cantitate_oferta: a.cantitate, nr_cant: 0, ncs_cant: 0, aa_cant: 0, revizuit: null, revizuit_sursa: null,
      lucrat: null, lucrat_incert: [], decontat: rot3(dec.get(a.cheie) || 0), decontat_incert: decIncert.get(a.cheie) || [],
      nefacturat: null, valoare_nefacturata: null, renuntat_lucrat: false, decontat_peste_lucrat: null, lucrat_peste_revizuit: null,
      jurnal_rand: j ? j.rand : null, jurnal_legatura: j ? j.legatura.nivel : null, avertismente: [],
    }
    if (j?.legatura?.avertisment) r.avertismente.push(j.legatura.avertisment)
    // revizuit
    const jNr = j ? j.nr_renuntare || 0 : 0, jNcs = j ? j.ncs || 0 : 0
    if (mod) {
      const v = mod.get(a.cheie) || { nr: 0, ncs: 0, aa: 0 }
      Object.assign(r, { nr_cant: rot3(v.nr), ncs_cant: rot3(v.ncs), aa_cant: rot3(v.aa), revizuit_sursa: 'erp' })
      if (j && (Math.abs(-jNr - v.nr) > TOL_CANTITATE || Math.abs(jNcs - v.ncs) > TOL_CANTITATE)) r.avertismente.push(`jurnalul are NR ${jNr} / NCS ${jNcs}, ERP-ul NR ${rot3(-v.nr)} / NCS ${rot3(v.ncs)}`)
    } else if (j) Object.assign(r, { nr_cant: rot3(-jNr), ncs_cant: rot3(jNcs), revizuit_sursa: 'jurnal' })
    else r.revizuit_sursa = 'oferta'
    if (a.cantitate != null) r.revizuit = rot3(a.cantitate + r.nr_cant + r.ncs_cant + r.aa_cant)
    const renuntatPrinNr = r.nr_cant < -TOL_CANTITATE && r.revizuit != null && r.revizuit <= TOL_CANTITATE
    // lucrat la dată
    if (j) {
      r.lucrat = rot3(j.zile.filter(z => z[0] <= data).reduce((s, z) => s + z[1], 0))
      r.lucrat_incert = (j.incert || []).filter(x => x.zi == null || x.zi <= data).map(x => `${x.motiv} (${x.sursa})`)
    }
    if (r.lucrat != null && r.revizuit != null) {
      const rev = Math.max(0, r.revizuit)
      if (renuntatPrinNr && r.lucrat > TOL_CANTITATE) { r.renuntat_lucrat = true; r.nefacturat = 0 }
      else r.nefacturat = rot3(Math.max(0, Math.min(r.lucrat, rev) - r.decontat))
      if (r.decontat - r.lucrat > TOL_CANTITATE) r.decontat_peste_lucrat = rot3(r.decontat - r.lucrat)
      if (!r.renuntat_lucrat && r.lucrat - rev > TOL_CANTITATE) r.lucrat_peste_revizuit = rot3(r.lucrat - rev)
      if (r.pret_unitar != null) r.valoare_nefacturata = rot2(r.nefacturat * r.pret_unitar)
    }
    r.incert = r.lucrat_incert.length > 0 || r.decontat_incert.length > 0 || r.revizuit == null
    return r
  })
  const valoare = (q, p) => (q == null || p == null ? 0 : q * p)
  const liste = {
    de_facturat: articole.filter(r => r.nefacturat > TOL_CANTITATE && !r.renuntat_lucrat).map(r => r.cheie),
    renuntat_lucrat: articole.filter(r => r.renuntat_lucrat).map(r => r.cheie),
    decontat_peste_lucrat: articole.filter(r => r.decontat_peste_lucrat != null).map(r => r.cheie),
    lucrat_peste_revizuit: articole.filter(r => r.lucrat_peste_revizuit != null).map(r => r.cheie),
    fara_jurnal: articole.filter(r => r.lucrat == null).map(r => r.cheie),
    incerte: articole.filter(r => r.incert).map(r => r.cheie),
    decontat_nelegat, modificari_nelegate: mod_nelegate,
    jurnal_de_verificat: (legare?.articole || []).filter(j => j.legatura?.nivel === 'de_verificat').map(j => ({ rand: j.rand, cod: j.cod, stadiu: j.stadiu_text, motiv: j.legatura.motiv, lucrat: rot3(j.zile.filter(z => z[0] <= data).reduce((s, z) => s + z[1], 0)) })),
  }
  const totalPe = cheie => {
    const m = new Map()
    for (const r of articole) {
      const k = cheie(r)
      if (!m.has(k.id)) m.set(k.id, { ...k, articole: 0, fara_jurnal: 0, incerte: 0, valoare_revizuita: 0, valoare_lucrata_in_limita: 0, valoare_decontata: 0, valoare_nefacturata: 0, valoare_renuntat_lucrat: 0, valoare_peste_revizuit: 0 })
      const t = m.get(k.id)
      t.articole++
      if (r.lucrat == null) t.fara_jurnal++
      if (r.incert) t.incerte++
      t.valoare_revizuita += valoare(Math.max(0, r.revizuit ?? 0), r.pret_unitar)
      t.valoare_decontata += valoare(r.decontat, r.pret_unitar)
      if (r.lucrat != null) {
        if (r.renuntat_lucrat) t.valoare_renuntat_lucrat += valoare(r.lucrat, r.pret_unitar)
        else t.valoare_lucrata_in_limita += valoare(Math.min(r.lucrat, Math.max(0, r.revizuit ?? 0)), r.pret_unitar)
        t.valoare_nefacturata += r.valoare_nefacturata || 0
        t.valoare_peste_revizuit += valoare(r.lucrat_peste_revizuit, r.pret_unitar)
      }
    }
    return [...m.values()].map(t => ({ ...t, ...Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith('valoare_')).map(([k, v]) => [k, rot2(v)])) }))
  }
  const totaluri = {
    pe_tronson: totalPe(r => ({ id: parteCheie(r.obiect_cod), obiect_cod: r.obiect_cod, obiect_nume: r.obiect_nume })),
    pe_tip_lucrare: totalPe(r => ({ id: cheieTip(r.tip_lucrare), tip_lucrare: r.tip_lucrare })),
  }
  totaluri.proiect = totalPe(() => ({ id: 'proiect' }))[0] || null
  // factorul devizului (indirecte + profit peste cheltuielile directe din articole), ca valorile directe să poată fi duse la prețul ofertei
  const factori = [...idx.peCod.values()].map(o => ({ deviz_cod: o.deviz_cod, factor: o.control?.total_general && o.control?.articole?.total ? Math.round(o.control.total_general / o.control.articole.total * 1e6) / 1e6 : null }))
  return { data, articole, liste, totaluri, factori_deviz: factori, probleme, complet: probleme.length === 0 && liste.incerte.length === 0 }
}
