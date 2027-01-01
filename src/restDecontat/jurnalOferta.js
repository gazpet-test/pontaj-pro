// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/jurnalOferta.js — legarea jurnalului de șantier (jurnalSantier.js) de ofertă (ofertaDoclib.js) și comparația pe articol
// la o dată aleasă: lucrat (jurnal) / decontat (situațiile F3, parsareSituatie.js) / revizuit (ofertă + NR + NCS). Funcții pure, fără BD.
//
// LEGAREA (nimic legat prin ghicire, L11):
//   deviz: codul scris în stadiu (ZZ0203 …) dacă există în ofertă, altfel obiect + capitol („4.1.2/1”, unic în obiect); obiectul și
//          capitolul, când există în ambele, TREBUIE să fie aceleași — altfel tot stadiul e „de verificat”.
//   rând:  (1) poziția în stadiu = nr-ul articolului în deviz ȘI același cod → „pozitie”;
//          (2) altfel același cod + aceeași cantitate de ofertă (convertită în UM-ul ofertei), UNICĂ printre articolele nelegate ale devizului
//              → „cod_cantitate”;
//          (3) altfel „de_verificat”, cu motivul. Un articol al ofertei se leagă cel mult de un rând de jurnal (pașii (1) pe tot devizul
//          înaintea pașilor (2)).
//   UM: jurnalul și situația își păstrează cantitățile în UM-ul PROPRIU; în comparație ele se duc în UM-ul ofertei DOAR prin factorii siguri
//       din um.js (factorUm: „MC” → „100 MC.” × 0,01, „M” → „HM.” × 0,01 …), ÎNAINTE de potrivirea cantităților și de orice calcul; prețul
//       rămâne cel al ofertei, pe UM-ul ofertei. Fără conversie sigură (altă bază, UM necunoscut scris altfel, UM gol) = „de verificat”.
//   cheia = cea a ofertei (cheieClient, oglinda fn_rest_decontat_cheie).
// COMPARAȚIA (pe articolul ofertei, în UM-ul ofertei):
//   lucrat   = suma zilelor ≤ data din rândul de jurnal legat; fără rând legat = NECUNOSCUT (null), nu 0 (L18);
//   decontat = suma cantităților liniilor de situație legate (aceeași cheie; nr decide doar când codul se repetă), din lunile încheiate
//              până la data aleasă (luna situației se consideră decontată la ultima ei zi); linie fără lună / an = incertă; o linie marcată
//              „diverse” / „organizare de șantier” de cititorul F3 se leagă la fel (dacă are articol în ofertă) — nu se sare tăcut;
//   revizuit = cantitatea ofertei + NR (cu minus) + NCS; sursa: `modificari` din ERP (semnate, ca în BD) când sunt date, altfel coloanele
//              jurnalului (NR scris pozitiv → se scade); ambele surse, când diferă = avertisment pe articol. NR / NCS / revizuit NECITIBILE
//              în jurnal (#VALUE!, text, dată) = revizuit NECUNOSCUT (null), nu 0; modificare din ERP fără cantitate / cu tip necunoscut = la fel;
//   nefacturat = max(0, min(lucrat, revizuit) − decontat), în cantitate și în lei la prețul unitar al ofertei (cheltuieli directe,
//              fără indirecte și profit — factorul devizului e dat separat);
//   incert   = lucrat / decontat / revizuit îndoielnice: articolul NU intră la „de facturat” și nici în totalurile certe (valoare_*), ci în
//              lista „de_facturat_incert” și în totalurile separate (valoare_*_incert);
//   „renunțat prin act, apare lucrat” = revizuit ≤ 0 prin NR și lucrat > 0: listă separată, NICIODATĂ la de facturat;
//   separat: decontat peste lucrat, lucrat peste revizuit; totaluri pe tronson (obiect) și pe tipul lucrării (numele devizului fără
//   capitol și fără identificatorii locului).
//   complet  = DOAR dacă nu există niciun motiv de incompletitudine: ofertă necitită / nereconciliată, jurnal lipsă / incomplet, situații
//              necitite complet, rânduri de jurnal / stadii nelegate, articole fără jurnal, linii de situație / modificări fără articol,
//              articole incerte, alte probleme; motivele sunt scrise în `motive_incomplet`.
// ═══════════════════════════════════════════════════════════════════════════
import { cheieClient, parteCheie } from './potrivire.js'
import { factorUm } from './um.js'
import { norm } from '../lib/diacritice.js'

export const NIVELURI_LEGARE = ['pozitie', 'cod_cantitate', 'de_verificat']
/** toleranța pe cantități (3 zecimale, ca în fișiere), în UM-ul ofertei */
export const TOL_CANTITATE = 0.0005
/** rotunjirea cantităților: 6 zecimale (după conversia UM, 1 KG = 0,001 T nu trebuie să devină 0) */
const rotQ = x => Math.round(x * 1e10) / 1e10 // 10 zecimale: 0,001 MP = 0,0000001 HA trebuie să rămână
const rot2 = x => Math.round(x * 100) / 100

/** codul pentru comparația jurnal ↔ ofertă: cheia (parteCheie) fără spații și fără „%” (calibrat: jurnalul scrie uneori simbolul fără „%”) */
export const codComparabil = s => parteCheie(s).replace(/[ %]/g, '')
/** numărul obiectului: „0001” / „1 TRONSON 1” → 1; altfel null */
export const numarObiect = s => { const m = String(s ?? '').trim().match(/^0*(\d+)(?=\D|$)/); return m ? Number(m[1]) : null }

/**
 * tipul lucrării din numele devizului / stadiului: fără capitol („4.1.1/2”), tăiat la primul cuvânt cu cifre (TDZ9, tr.99, SRZ9, DZ999)
 * și fără „tr.” / „tronson” rămase la final: „4.1.1/2 Subtraversare apa TAZ9 Pârâul Fictiv” → „Subtraversare apa”.
 */
export function tipLucrare(numeDeviz) {
  // capitolul, oricum ar fi scris („4.1.1/2”, „4.1.20 /1”, „4 2.12 /5”) = cifrele, punctele, „/” și spațiile de la început
  let s = String(numeDeviz ?? '').replace(/\s+/g, ' ').trim().replace(/^[A-Z]{2}\d{4} /, '').replace(/^[\d./ ]+/, '')
  const cuv = s.split(' ')
  const i = cuv.findIndex(w => /\d/.test(w))
  s = (i < 0 ? cuv : cuv.slice(0, i)).join(' ').replace(/[ -]*(?:\btr\.?|\btronson)$/i, '').replace(/[ ,;:-]+$/, '').trim()
  return s || '(fără nume)'
}
/** cheia de grupare pe tipul lucrării (O SINGURĂ definiție: totalurile directe și cele cu indirecte grupează la fel, L19) */
export const cheieTip = s => norm(s)
/** valoarea în bani (întreg) a unei sume în lei: regula UNICĂ de rotunjire a totalurilor (fiecare articol rotunjit la bani, apoi adunat) */
export const bani = v => (v == null || !Number.isFinite(v) ? 0 : Math.round(v * 100))
/** diferențele dintre totalul afișat (suma valorilor rotunjite pe articol) și suma nerotunjită, la nivel de ban */
export const diferenteRotunjire = (afisat, exact) => Object.keys(exact)
  .filter(k => Math.round(exact[k] * 100) !== afisat[k])
  .map(k => ({ camp: k, afisat: afisat[k] / 100, nerotunjit: rot2(exact[k]) }))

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
    // factorul SIGUR jurnal → ofertă (null = fără conversie sigură → de verificat)
    const fUm = (a, o) => factorUm(a.um, o.um)
    const faraConversie = (a, o) => `UM fără conversie sigură: jurnal „${a.um}”, ofertă „${o.um}”`
    const legat = (a, o, nivel, motiv) => {
      const f = fUm(a, o)
      return { nivel, cheie: o.cheie, deviz_cod: o.deviz_cod, nr: o.nr, oferta: o, factor_um: f, um_jurnal: a.um, um_oferta: o.um, ...(motiv ? { motiv } : {}) }
    }
    // (1) poziția + codul, pe tot devizul
    for (const a of arts) {
      if (a.context_incert) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: 'articolul nu are obiect / stadiu sigur în jurnal' }); continue }
      const o = O.find(x => Number(x.nr) === a.pozitie)
      if (o && codComparabil(o.cod) === codComparabil(a.cod) && !luate.has(o)) {
        if (fUm(a, o) == null) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: `poziția ${a.pozitie} are codul ${o.cod}, dar ${faraConversie(a, o)}` }); luate.add(o); continue }
        luate.add(o)
        rezultat.set(a, legat(a, o, 'pozitie'))
      }
    }
    // (2) cod + cantitate unică printre articolele nelegate; cantitatea jurnalului e dusă întâi în UM-ul articolului (fără conversie
    //     sigură se compară cifra scrisă, doar ca să poată fi numit articolul în motiv — legarea rămâne „de verificat”)
    for (const a of arts) {
      if (rezultat.has(a)) continue
      const cantInUm = x => (a.cantitate_oferta == null ? null : fUm(a, x) == null ? a.cantitate_oferta : rotQ(a.cantitate_oferta * fUm(a, x)))
      const cand = O.filter(x => !luate.has(x) && codComparabil(x.cod) === codComparabil(a.cod) && cantInUm(x) != null && x.cantitate != null && Math.abs(x.cantitate - cantInUm(x)) <= TOL_CANTITATE)
      if (cand.length === 1) {
        const o = cand[0]
        if (fUm(a, o) == null) { rezultat.set(a, { nivel: 'de_verificat', cheie: null, motiv: `cod + cantitate duc la articolul ${o.nr}, dar ${faraConversie(a, o)}` }); continue }
        luate.add(o)
        rezultat.set(a, legat(a, o, 'cod_cantitate', `poziția ${a.pozitie} din jurnal ≠ nr. ${o.nr} din ofertă`))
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
    const cantConv = l.oferta && a.cantitate_oferta != null && l.factor_um != null ? rotQ(a.cantitate_oferta * l.factor_um) : null
    const avertisment = cantConv != null && l.oferta.cantitate != null && Math.abs(l.oferta.cantitate - cantConv) > TOL_CANTITATE
      ? `cantitatea de ofertă din jurnal (${a.cantitate_oferta}${l.factor_um !== 1 ? ` ${a.um} = ${cantConv} ${l.oferta.um}` : ''}) ≠ oferta (${l.oferta.cantitate})` : null
    const { oferta, ...fara } = l
    return { ...a, legatura: { ...fara, avertisment } }
  })
  const toateOferta = [...idx.peCod.values()].flatMap(o => o.articole)
  const devizeCuStadiu = new Set([...folositeDeviz.keys()])
  const rezumat = NIVELURI_LEGARE.reduce((o, n) => ({ ...o, [n]: articole.filter(a => a.legatura.nivel === n).length }), {})
  return {
    articole, stadii, probleme, rezumat,
    // starea jurnalului, pentru `complet` din comparație (un jurnal lipsă / incomplet nu se pierde la legare)
    jurnal_lipsa: !jurnal, jurnal_complet: jurnal?.complet === true, jurnal_probleme: Array.isArray(jurnal?.probleme) ? jurnal.probleme.length : null,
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
 *   situatii    = rezultatele parseSituatieF3 (cu `devize[].luna / an / linii`, `complet`, `probleme`), opțional cu `eticheta`; o linie cu
 *                 `cheie` (situațiile confirmate în ERP) se leagă direct pe cheia articolului, dacă ea există în ofertă;
 *   modificari  = null (revizuit din coloanele jurnalului) SAU [{ cheie | (obiect_cod, deviz_cod, cod, nr), cantitate (cu semn: NR −, NCS +),
 *                 tip: 'NR' | 'NCS' | 'AA', um (opțional; lipsă = UM-ul ofertei) }] din ERP (tablou gol = ERP-ul spune că nu sunt modificări);
 *                 cantitate null + `motiv` = sursele nu se pot separa pe acea cheie → revizuitul articolului e NECUNOSCUT, cu motivul scris;
 *                 situațiile: o linie cu `cheie` se leagă DOAR pe ea (cheie absentă din ofertă = nelegată, articolele cu același cod incerte);
 *   totalurile: fiecare valoare pe articol rotunjită la bani, totalurile = suma lor (diferențele față de suma nerotunjită, listate);
 *   data        = 'AAAA-LL-ZZ'.
 */
export function comparaLaData({ oferte, legare, situatii = [], modificari = null, data }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data || ''))) throw new Error('data comparației trebuie să fie AAAA-LL-ZZ')
  const probleme = [...(legare?.probleme || [])]
  const idx = indexOferte(oferte)
  for (const p of idx.probleme) if (!probleme.some(q => q.motiv === p.motiv)) probleme.push(p)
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
    if (c.length > 1) { const n = c.filter(x => parteCheie(x.a.nr) === parteCheie(nr)); return n.length === 1 ? { x: n[0] } : { motiv: `codul ${cod} se repetă în devizul ${deviz} și nr-ul ${nr ?? '—'} nu decide`, candidati: c } }
    return { motiv: `articolul ${obiect}|${deviz}|${cod} nu există în ofertă` }
  }

  // jurnal: rândul legat → articol
  const jurnalPe = new Map()
  for (const j of legare?.articole || []) if (j.legatura?.cheie) jurnalPe.set(j.legatura.cheie, j)

  // decontat: liniile situațiilor din lunile încheiate până la data aleasă
  const dec = new Map(), decIncert = new Map(), decNote = new Map(), decFactor = new Map(), decontat_nelegat = [], vazut = new Map()
  const adauga = (m, k, v) => m.set(k, [...(m.get(k) || []), v])
  situatii.forEach((s, si) => {
    const et = s.eticheta || `situația ${si + 1}`
    for (const d of s.devize || []) {
      const kLuna = d.luna && d.an ? `${parteCheie(d.deviz_cod)}|${d.an}-${d.luna}` : null
      if (kLuna) {
        if (vazut.has(kLuna) && vazut.get(kLuna) !== si) probleme.push({ motiv: `devizul ${d.deviz_cod} pe luna ${d.luna}/${d.an} apare în două situații (${situatii[vazut.get(kLuna)].eticheta || `situația ${vazut.get(kLuna) + 1}`} și ${et}) — posibilă dublare; articolele lui sunt marcate incerte` })
        else vazut.set(kLuna, si)
      }
      // situație citită cu probleme: pot lipsi linii, deci decontatul devizelor ei nu e sigur
      if (s.complet === false && (!d.luna || !d.an || sfarsitLuna(d.an, d.luna) <= data)) for (const x of art) if (parteCheie(x.a.deviz_cod) === parteCheie(d.deviz_cod)) adauga(decIncert, x.a.cheie, `${et}: situația nu e citită complet`)
      const dubla = kLuna && vazut.get(kLuna) !== si
      for (const l of d.linii || []) {
        // orice linie se leagă (și cele marcate „diverse” / „os” de cititorul F3 după denumire): cu articol în ofertă = decontat; fără = listată
        const tip = l.tip_rand && l.tip_rand !== 'articol' ? l.tip_rand : null
        const nelegat = motiv => decontat_nelegat.push({ situatie: et, deviz_cod: l.deviz_cod, nr: l.nr, cod: l.cod, um: l.um, cantitate: l.cantitate, tip_rand: l.tip_rand ?? null, motiv })
        // linia care poartă cheia articolului din bază (situațiile confirmate în ERP) se leagă DOAR pe ea; altfel după obiect / deviz / cod.
        // Cheia explicită absentă din oferta curentă (ofertă înlocuită, articol renumerotat) = linia rămâne NELEGATĂ: nu se mută pe alt
        // articol cu același cod (decontatul ar trece pe alt articol); articolele cu același cod în deviz devin incerte (L09 / L18).
        const g = l.cheie
          ? (peCheie.has(l.cheie) ? { x: peCheie.get(l.cheie) }
            : { motiv: `cheia articolului din situație (${l.cheie}) nu mai există în oferta curentă — linia nu se mută pe alt articol`,
                candidati: peCheie0.get(cheieClient(l.obiect_cod, l.deviz_cod, l.cod, null)) || [] })
          : gaseste(l.obiect_cod, l.deviz_cod, l.cod, l.nr)
        // linia există, dar nu se poate aduna: fiecare articol pe care l-ar putea privi devine incert (altfel ar părea nedecontat, L18)
        const inPerioada = !d.luna || !d.an || sfarsitLuna(d.an, d.luna) <= data
        const marcheaza = (xs, motiv) => { if (inPerioada) for (const x of xs) adauga(decIncert, x.a.cheie, `${et}: ${motiv}`) }
        if (!g.x) marcheaza(g.candidati || [], g.motiv)
        if (!g.x) { nelegat(tip ? `linie marcată „${tip}” în situație, fără articol în ofertă (${g.motiv})` : g.motiv); continue }
        const k = g.x.a.cheie
        const f = factorUm(l.um, g.x.a.um)
        if (f == null) marcheaza([g.x], `linie în „${l.um}”, ofertă „${g.x.a.um}” — UM fără conversie sigură`)
        if (f == null) { nelegat(`UM fără conversie sigură: situație „${l.um}”, ofertă „${g.x.a.um}”`); continue }
        if (!d.luna || !d.an) { adauga(decIncert, k, `${et}: devizul ${d.deviz_cod} fără lună / an`); continue }
        if (sfarsitLuna(d.an, d.luna) > data) continue
        if (l.cantitate == null || !Number.isFinite(l.cantitate)) { adauga(decIncert, k, `${et}: cantitate necitită`); continue }
        if (dubla) adauga(decIncert, k, `${et}: deviz pe aceeași lună în două situații`)
        if (tip) adauga(decNote, k, `${et}: linia ${l.nr} e marcată „${tip}” în situație, dar are articol în ofertă — se adună la decontat`)
        if (f !== 1) adauga(decNote, k, `${et}: ${l.cantitate} ${l.um} = ${rotQ(l.cantitate * f)} ${g.x.a.um}`)
        decFactor.set(k, Math.max(decFactor.get(k) || 0, f))
        dec.set(k, (dec.get(k) || 0) + l.cantitate * f)
      }
    }
  })
  if (decontat_nelegat.length) probleme.push({ motiv: `${decontat_nelegat.length} linii de situație nu au articol în ofertă (sau UM fără conversie sigură) — nu intră în decontat` })

  // modificări din ERP (NR / NCS / AA, cu semn), în UM-ul ofertei; una fără cantitate / cu tip necunoscut / cu UM neconvertibil pe un
  // articol găsit face revizuitul acelui articol NECUNOSCUT (nu îl ignorăm)
  let mod = null
  const mod_nelegate = [], modNecunoscut = new Map()
  if (Array.isArray(modificari)) {
    mod = new Map()
    for (const m of modificari) {
      const x = m.cheie ? peCheie.get(m.cheie) : gaseste(m.obiect_cod, m.deviz_cod, m.cod, m.nr).x
      const tip = String(m.tip || '').trim().toUpperCase()
      const f = x ? (m.um == null || m.um === '' ? 1 : factorUm(m.um, x.a.um)) : null
      // cantitatea lipsă cu motivul dat de server (ex. sursele NR / NCS / AA nu se pot separa pe cheie) = motivul lui, spus omului
      const deCe = !x ? 'fără articol în ofertă' : !Number.isFinite(m.cantitate) ? (m.motiv ? `nu se poate separa pe surse: ${m.motiv}` : 'fără cantitate') :!['NR', 'NCS', 'AA'].includes(tip) ? `tip necunoscut („${m.tip ?? ''}”)` : f == null ? `UM fără conversie sigură („${m.um}” → „${x.a.um}”)` : null
      if (deCe) { mod_nelegate.push({ ...m, motiv: deCe }); if (x) adauga(modNecunoscut, x.a.cheie, `modificare din ERP ${deCe}`); continue }
      const v = mod.get(x.a.cheie) || { nr: 0, ncs: 0, aa: 0, f: 1 }
      v.f = Math.min(v.f, f)
      const q = m.cantitate * f
      if (tip === 'NR') v.nr += q; else if (tip === 'NCS') v.ncs += q; else v.aa += q
      mod.set(x.a.cheie, v)
    }
    if (mod_nelegate.length) probleme.push({ motiv: `${mod_nelegate.length} modificări (NR / NCS / AA) nu au articol în ofertă, cantitate, tip sau UM sigur — revizuitul lor e necunoscut` })
  }

  const articole = art.map(({ a, o }) => {
    const j = jurnalPe.get(a.cheie)
    const r = {
      cheie: a.cheie, obiect_cod: a.obiect_cod, obiect_nume: a.obiect_nume, deviz_cod: a.deviz_cod, deviz_nume: a.deviz_nume,
      tip_lucrare: tipLucrare(a.deviz_nume), nr: a.nr, cod: a.cod, denumire: a.denumire, um: a.um, pret_unitar: a.pret_unitar,
      cantitate_oferta: a.cantitate, nr_cant: 0, ncs_cant: 0, aa_cant: 0, revizuit: null, revizuit_sursa: null, revizuit_incert: [], oferta_incert: o.complet === true ? [] : ['devizul ofertei nu e citit complet / reconciliat'],
      lucrat: null, lucrat_incert: [], jurnal_incert: [], decontat: rotQ(dec.get(a.cheie) || 0), decontat_incert: decIncert.get(a.cheie) || [],
      nefacturat: null, valoare_nefacturata: null, renuntat_lucrat: false, decontat_peste_lucrat: null, lucrat_peste_revizuit: null,
      jurnal_rand: j ? j.rand : null, jurnal_legatura: j ? j.legatura.nivel : null, jurnal_um: j ? j.um : null, jurnal_factor_um: null,
      lucrat_um_jurnal: null, avertismente: [...(decNote.get(a.cheie) || [])],
    }
    if (j?.legatura?.avertisment) r.avertismente.push(j.legatura.avertisment)
    // factorul jurnal → ofertă (aceeași regulă ca la legare; lipsă = legătură veche fără factor → recalculat, null = nu se poate)
    const fj = j ? (j.legatura.factor_um ?? factorUm(j.um, a.um)) : null
    if (j) r.jurnal_factor_um = fj
    if (j && fj == null) r.revizuit_incert.push(`UM fără conversie sigură: jurnal „${j.um}”, ofertă „${a.um}”`)
    // revizuit: NR / NCS / revizuit necitibile în jurnal = necunoscut (nu 0)
    const necitJ = j ? ['nr_renuntare', 'ncs', 'revizuit'].filter(c => j.necitite?.[c]).map(c => j.necitite[c]) : []
    const jNr = j && fj != null ? (j.nr_renuntare || 0) * fj : 0, jNcs = j && fj != null ? (j.ncs || 0) * fj : 0
    if (mod) {
      const v = mod.get(a.cheie) || { nr: 0, ncs: 0, aa: 0 }
      Object.assign(r, { nr_cant: rotQ(v.nr), ncs_cant: rotQ(v.ncs), aa_cant: rotQ(v.aa), revizuit_sursa: 'erp' })
      for (const x of modNecunoscut.get(a.cheie) || []) r.revizuit_incert.push(x)
      for (const x of necitJ) r.avertismente.push(`jurnalul are o celulă necitibilă (${x}); revizuitul vine din ERP`)
      if (j && fj != null && !necitJ.length && (Math.abs(-jNr - v.nr) > TOL_CANTITATE || Math.abs(jNcs - v.ncs) > TOL_CANTITATE)) r.avertismente.push(`jurnalul are NR ${rotQ(jNr)} / NCS ${rotQ(jNcs)}, ERP-ul NR ${rotQ(-v.nr)} / NCS ${rotQ(v.ncs)}`)
    } else if (j) {
      Object.assign(r, { nr_cant: rotQ(-jNr), ncs_cant: rotQ(jNcs), revizuit_sursa: 'jurnal' })
      for (const x of necitJ) r.revizuit_incert.push(`celulă necitibilă în jurnal: ${x}`)
    } else r.revizuit_sursa = 'oferta'
    if (a.cantitate != null && !r.revizuit_incert.length) r.revizuit = rotQ(a.cantitate + r.nr_cant + r.ncs_cant + r.aa_cant)
    // renunțat TOT: restul e sub precizia celei mai fine UM în care s-au scris modificările (ofertă 1 × 100 MC, NR 99,99 MC → rămân 0,01 MC reali)
    const tolNr = TOL_CANTITATE * Math.min(1, mod ? (mod.get(a.cheie)?.f ?? 1) : (fj || 1))
    const renuntatPrinNr = r.nr_cant < -tolNr && r.revizuit != null && r.revizuit <= tolNr
    // lucrat la dată (în UM-ul jurnalului, apoi în UM-ul ofertei)
    if (j) {
      r.lucrat_um_jurnal = rotQ(j.zile.filter(z => z[0] <= data).reduce((s, z) => s + z[1], 0))
      // celulele zilelor (fără `camp`) privesc lucratul; cele din coloanele fixe (CANT., NR, NCS, revizuit, realizat, rest) = jurnal_incert
      r.lucrat_incert = (j.incert || []).filter(x => !x.camp && (x.zi == null || x.zi <= data)).map(x => `${x.motiv} (${x.sursa})`)
      r.jurnal_incert = (j.incert || []).filter(x => x.camp).map(x => `${x.motiv} (${x.sursa})`)
      if (fj != null) r.lucrat = rotQ(r.lucrat_um_jurnal * fj)
      if (fj != null && fj !== 1) r.avertismente.push(`jurnalul scrie în „${j.um}”: lucrat ${r.lucrat_um_jurnal} ${j.um} = ${r.lucrat} ${a.um}`)
    }
    // toleranța la 3 zecimale în UM-ul în care a fost SCRISĂ cantitatea (jurnal / situație), dusă în UM-ul ofertei: 0,01 MC = 0,0001 × 100 MC e real
    const tol = TOL_CANTITATE * Math.max(fj || 0, decFactor.get(a.cheie) || 0) || TOL_CANTITATE
    r.de_facturat = false
    if (r.lucrat != null && r.revizuit != null) {
      const rev = Math.max(0, r.revizuit)
      if (renuntatPrinNr && r.lucrat > tol) { r.renuntat_lucrat = true; r.nefacturat = 0 }
      else r.nefacturat = rotQ(Math.max(0, Math.min(r.lucrat, rev) - r.decontat))
      if (r.decontat - r.lucrat > tol) r.decontat_peste_lucrat = rotQ(r.decontat - r.lucrat)
      if (!r.renuntat_lucrat && r.lucrat - rev > Math.max(tol, TOL_CANTITATE)) r.lucrat_peste_revizuit = rotQ(r.lucrat - rev)
      r.de_facturat = !r.renuntat_lucrat && r.nefacturat > tol
      if (r.pret_unitar != null) r.valoare_nefacturata = rot2(r.nefacturat * r.pret_unitar)
    }
    r.incert = r.oferta_incert.length > 0 || r.lucrat_incert.length > 0 || r.jurnal_incert.length > 0 || r.decontat_incert.length > 0 || r.revizuit_incert.length > 0 || r.revizuit == null
    return r
  })
  const valoare = (q, p) => (q == null || p == null ? 0 : q * p)
  const sumaZile = j => rotQ(j.zile.filter(z => z[0] <= data).reduce((s, z) => s + z[1], 0))
  const liste = {
    // DOAR articolele certe; cele incerte cu nefacturat calculat stau separat (nu se facturează până nu se lămuresc)
    de_facturat: articole.filter(r => !r.incert && r.de_facturat).map(r => r.cheie),
    de_facturat_incert: articole.filter(r => r.incert && r.de_facturat).map(r => r.cheie),
    renuntat_lucrat: articole.filter(r => r.renuntat_lucrat).map(r => r.cheie),
    decontat_peste_lucrat: articole.filter(r => r.decontat_peste_lucrat != null).map(r => r.cheie),
    lucrat_peste_revizuit: articole.filter(r => r.lucrat_peste_revizuit != null).map(r => r.cheie),
    fara_jurnal: articole.filter(r => r.jurnal_rand == null).map(r => r.cheie),
    incerte: articole.filter(r => r.incert).map(r => r.cheie),
    decontat_nelegat, modificari_nelegate: mod_nelegate,
    jurnal_de_verificat: (legare?.articole || []).filter(j => j.legatura?.nivel === 'de_verificat').map(j => ({ rand: j.rand, cod: j.cod, um: j.um, stadiu: j.stadiu_text, motiv: j.legatura.motiv, lucrat: sumaZile(j) })),
  }
  // totalurile certe (valoare_*) și cele ale articolelor incerte (valoare_*_incert), niciodată amestecate.
  // O SINGURĂ regulă de rotunjire: fiecare valoare pe articol se rotunjește la bani, iar orice total (tronson, tip, proiect) = suma acestor
  // valori (în bani întregi) → totalul proiectului = suma rândurilor afișate. Unde suma nerotunjită ar da alt ban, diferența e listată în
  // `diferente_rotunjire` (ecranul o spune), nu ascunsă.
  const CAMPURI_VAL = ['valoare_revizuita', 'valoare_lucrata_in_limita', 'valoare_decontata', 'valoare_nefacturata', 'valoare_renuntat_lucrat', 'valoare_peste_revizuit']
  const totalPe = cheie => {
    const m = new Map()
    for (const r of articole) {
      const k = cheie(r)
      const zero = () => Object.fromEntries(CAMPURI_VAL.flatMap(c => [[c, 0], [`${c}_incert`, 0]]))
      if (!m.has(k.id)) m.set(k.id, { t: { ...k, articole: 0, fara_jurnal: 0, incerte: 0 }, b: zero(), x: zero() })
      const { t, b, x } = m.get(k.id)
      const add = (camp, v) => { const c = r.incert ? `${camp}_incert` : camp; b[c] += bani(v); x[c] += v }
      t.articole++
      if (r.jurnal_rand == null) t.fara_jurnal++
      if (r.incert) t.incerte++
      add('valoare_revizuita', valoare(r.revizuit == null ? null : Math.max(0, r.revizuit), r.pret_unitar))
      add('valoare_decontata', valoare(r.decontat, r.pret_unitar))
      if (r.lucrat != null) {
        if (r.renuntat_lucrat) add('valoare_renuntat_lucrat', valoare(r.lucrat, r.pret_unitar))
        else if (r.revizuit != null) add('valoare_lucrata_in_limita', valoare(Math.min(r.lucrat, Math.max(0, r.revizuit)), r.pret_unitar))
        add('valoare_nefacturata', r.valoare_nefacturata || 0)
        add('valoare_peste_revizuit', valoare(r.lucrat_peste_revizuit, r.pret_unitar))
      }
    }
    return [...m.values()].map(({ t, b, x }) => ({ ...t, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v / 100])), diferente_rotunjire: diferenteRotunjire(b, x) }))
  }
  const totaluri = {
    pe_tronson: totalPe(r => ({ id: parteCheie(r.obiect_cod), obiect_cod: r.obiect_cod, obiect_nume: r.obiect_nume })),
    pe_tip_lucrare: totalPe(r => ({ id: cheieTip(r.tip_lucrare), tip_lucrare: r.tip_lucrare })),
  }
  totaluri.proiect = totalPe(() => ({ id: 'proiect' }))[0] || null
  // factorul devizului (indirecte + profit peste cheltuielile directe din articole), ca valorile directe să poată fi duse la prețul ofertei
  const factori = [...idx.peCod.values()].map(o => ({ deviz_cod: o.deviz_cod, factor: o.control?.total_general && o.control?.articole?.total ? Math.round(o.control.total_general / o.control.articole.total * 1e6) / 1e6 : null }))

  // completitudinea: fiecare sursă lipsă / incompletă și fiecare legătură nerezolvată = un motiv scris (L12, L18)
  const motive = []
  const listaScurta = xs => `${xs.slice(0, 5).join(', ')}${xs.length > 5 ? ` … (+${xs.length - 5})` : ''}`
  if (!(oferte || []).length) motive.push('nicio ofertă citită')
  const ofNec = (oferte || []).filter(o => o?.complet !== true)
  if (ofNec.length) motive.push(`${ofNec.length} devize ale ofertei nu sunt citite complet / reconciliate (${listaScurta(ofNec.map(o => o?.deviz_cod || o?.fisier || '?'))})`)
  if (idx.dubluri.size) motive.push(`${idx.dubluri.size} coduri de deviz apar în mai multe fișiere de ofertă (${listaScurta([...idx.dubluri])}) — nu se folosesc`)
  if (!legare || legare.jurnal_lipsa) motive.push('jurnalul lipsește — lucratul e necunoscut pe toate articolele')
  else if (legare.jurnal_complet !== true) motive.push(`jurnalul nu e citit complet (${legare.jurnal_probleme ?? '?'} probleme în citire)`)
  const stadiiNel = (legare?.stadii || []).filter(s => s.nivel === 'de_verificat')
  if (stadiiNel.length) motive.push(`${stadiiNel.length} stadii din jurnal nu au deviz sigur în ofertă`)
  if (liste.jurnal_de_verificat.length) motive.push(`${liste.jurnal_de_verificat.length} rânduri de jurnal nelegate de ofertă (de verificat)`)
  if (legare && !legare.jurnal_lipsa && liste.fara_jurnal.length) motive.push(`${liste.fara_jurnal.length} articole ale ofertei fără rând de jurnal — lucratul lor e necunoscut`)
  const sitNec = situatii.map((s, i) => [s, i]).filter(([s]) => s?.complet !== true).map(([s, i]) => s?.eticheta || `situația ${i + 1}`)
  if (sitNec.length) motive.push(`${sitNec.length} situații nu sunt citite complet / reconciliate (${listaScurta(sitNec)})`)
  if (decontat_nelegat.length) motive.push(`${decontat_nelegat.length} linii de situație fără articol în ofertă / fără conversie UM`)
  if (mod_nelegate.length) motive.push(`${mod_nelegate.length} modificări din ERP nefolosibile`)
  if (liste.incerte.length) motive.push(`${liste.incerte.length} articole incerte (lucrat / decontat / revizuit îndoielnice)`)
  const alte = probleme.filter(p => !/linii de situație nu au articol|modificări \(NR \/ NCS \/ AA\)/.test(p.motiv))
  if (alte.length) motive.push(`${alte.length} alte probleme (vezi lista de probleme)`)
  return { data, articole, liste, totaluri, factori_deviz: factori, probleme, motive_incomplet: motive, complet: motive.length === 0 }
}
