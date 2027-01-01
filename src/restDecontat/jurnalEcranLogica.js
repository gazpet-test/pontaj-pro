// ═══════════════════════════════════════════════════════════════════════════
// restDecontat/jurnalEcranLogica.js — logica ecranelor „Jurnal de șantier” și „Oferta Doclib” din Rest de decontat (funcții pure, fără BD).
// Contractul cu migrarea 20270402a (NEAPLICATĂ până la „da”-ul owner-ului):
//   fn_executie_jurnal_stare / _surse (citire), fn_executie_jurnal_confirma (o versiune a jurnalului), fn_executie_jurnal_oferta_confirma
//   (un obiect al ofertei). Serverul REVERIFICĂ tot ce decide aici (zilele, diferențele din trecut, potrivirea, acceptările): ecranul doar
//   arată omului, ÎNAINTE de confirmare, exact ce va cere serverul (aceleași reguli, aceleași praguri — paritatea e testată pe PGlite).
// ═══════════════════════════════════════════════════════════════════════════
import { parteCheie, cheieClient } from './potrivire.js'
import { factorUm } from './um.js'
import { articolOfertaPentruRpcBaza, capitolDin } from './ofertaDoclib.js'
import { VERSIUNE_JURNAL } from './jurnalSantier.js'

export const SCHEMA_JURNAL = 'jurnal1'
/** sub acest procent de coduri ale jurnalului găsite în ofertă, jurnalul poate fi de la altă lucrare (serverul cere motiv) */
export const PRAG_POTRIVIRE = 0.6
/** diferența minimă (în UM-ul jurnalului) care contează la cantitățile din trecut — aceeași ca pe server */
export const TOL_DIFERENTA = 0.0005
export const MAX_ARTICOLE = 5000
export const MAX_CELULE = 20000
export const MAX_LINII_OBIECT = 5000
export const MAX_OCTETI_CERERE = 4 * 1024 * 1024

const eNumar = v => typeof v === 'number' && Number.isFinite(v)
/** 6 zecimale (ca numeric-ul verificat de server); -0 → 0 */
export const r6 = x => { const y = Math.round(x * 1e6) / 1e6; return y === 0 ? 0 : y }
const micro = x => Math.round(x * 1e6)
const rot2 = x => Math.round(x * 100) / 100
const intSauNull = v => (Number.isSafeInteger(v) && Math.abs(v) < 1e9 ? v : null)
const txt = (v, max = 2000) => (v == null || v === '' ? null : String(v).slice(0, max))

/** codul pentru potrivirea jurnal ↔ ofertă: oglinda fn_executie_jurnal_cod (majuscule, fără spații și fără „%”) */
export const codPotrivire = s => String(s ?? '').replace(/[ \t\n\r\f\v%]+/g, '').toUpperCase()

/**
 * cheiaJurnal: identitatea unui rând de jurnal ÎNTRE VERSIUNI (pentru diferențele din trecut): obiect | deviz (sau capitol / stadiu) | cod[faza] |
 * a câta apariție a acestei combinații în fișier (ordinea rândurilor). Un rând mutat în alt stadiu = alt articol (diferențele îl arată).
 */
export function cheiJurnal(articole) {
  const vazute = new Map()
  return (articole || []).map(a => {
    const ob = a.obiect_nr != null ? String(a.obiect_nr) : parteCheie(a.obiect_text).slice(0, 80) || '~'
    const dz = parteCheie(a.deviz_cod || a.capitol || a.stadiu_text).slice(0, 120) || '~'
    const cod = `${parteCheie(a.cod).slice(0, 120)}${a.faza != null ? `[${a.faza}]` : ''}`
    const k = `${ob}|${dz}|${cod}`
    const n = (vazute.get(k) || 0) + 1
    vazute.set(k, n)
    return `${k}|${n}`
  })
}

/** prima / ultima zi cu cantități și numărul celulelor (oglinda min / max calculate de server) */
export function zileJurnal(articole) {
  let prima = null, ultima = null, celule = 0
  for (const a of articole || []) for (const z of a.zile || []) {
    celule++
    if (prima == null || z[0] < prima) prima = z[0]
    if (ultima == null || z[0] > ultima) ultima = z[0]
  }
  return { prima_zi: prima, ultima_zi: ultima, celule }
}

/**
 * Articolele jurnalului citit → forma cerută de fn_executie_jurnal_confirma (câmpurile permise, numerele la 6 zecimale, zilele nenule).
 * Întoarce și ce s-a schimbat la rotunjire (o celulă care devine 0 la 6 zecimale nu se trimite — e scrisă în `rotunjite`, nu ascunsă).
 */
export function articolePentruServer(jurnal) {
  const chei = cheiJurnal(jurnal?.articole)
  const rotunjite = []
  const articole = (jurnal?.articole || []).map((a, i) => {
    const num = v => (eNumar(v) ? r6(v) : null)
    const zile = []
    for (const z of a.zile || []) {
      const q = eNumar(z[1]) ? r6(z[1]) : null
      if (q === 0 || q == null) { rotunjite.push({ rand: a.rand, zi: z[0], valoare: z[1], sursa: z[2] ?? null }); continue }
      zile.push(typeof z[2] === 'string' && z[2].length >= 1 && z[2].length <= 40 ? [z[0], q, z[2]] : [z[0], q])
    }
    return {
      cheie_jurnal: chei[i], rand: a.rand, grup: intSauNull(a.grup), obiect_text: txt(a.obiect_text), obiect_nr: intSauNull(a.obiect_nr),
      stadiu_text: txt(a.stadiu_text), deviz_cod: txt(a.deviz_cod), capitol: txt(a.capitol), pozitie: intSauNull(a.pozitie), cod: txt(a.cod),
      faza: intSauNull(a.faza), denumire: txt(a.denumire), um: txt(a.um), cantitate_oferta: num(a.cantitate_oferta), nr_renuntare: num(a.nr_renuntare),
      ncs: num(a.ncs), revizuit: num(a.revizuit), realizat_excel: num(a.realizat_excel), context_incert: a.context_incert === true,
      incert: Array.isArray(a.incert) ? a.incert.slice(0, 200) : [], necitite: a.necitite && typeof a.necitite === 'object' ? a.necitite : {}, zile,
    }
  })
  return { articole, rotunjite }
}

/**
 * diferenteTrecut(vechi, nou, ultimaZiActiva) → [{ cheie_jurnal, zi, vechi, nou }]: celulele din zilele ≤ ultima zi a versiunii ACTIVE unde
 * cantitatea nouă diferă de cea veche cu mai mult de 0,0005 (lipsă = 0). Oglinda exactă a numărării din fn_executie_jurnal_confirma (în
 * micro-unități, ca numeric-ul din BD, nu în virgulă mobilă).
 */
export function diferenteTrecut(vechi, nou, ultimaZiActiva) {
  if (!ultimaZiActiva) return []
  const harta = arts => {
    const m = new Map()
    for (const a of arts || []) for (const z of a.zile || []) if (z[0] <= ultimaZiActiva) m.set(JSON.stringify([a.cheie_jurnal, z[0]]), { k: a.cheie_jurnal, zi: z[0], q: z[1] })
    return m
  }
  const V = harta(vechi), N = harta(nou)
  const out = []
  for (const id of new Set([...V.keys(), ...N.keys()])) {
    const v = V.get(id), n = N.get(id)
    const qv = v ? v.q : 0, qn = n ? n.q : 0
    if (Math.abs(micro(qn) - micro(qv)) > 500) out.push({ cheie_jurnal: (v || n).k, zi: (v || n).zi, vechi: v ? v.q : null, nou: n ? n.q : null })
  }
  return out.sort((a, b) => (a.zi < b.zi ? -1 : a.zi > b.zi ? 1 : a.cheie_jurnal < b.cheie_jurnal ? -1 : a.cheie_jurnal > b.cheie_jurnal ? 1 : 0))
}

/**
 * potrivireCod(articoleJurnal, liniiOferta) → partea din codurile (nevide) ale jurnalului care există în ofertă, rotunjită la 4 zecimale;
 * null = oferta lipsește sau jurnalul nu are coduri (necunoscut = slab). Oglinda potrivirii din fn_executie_jurnal_confirma.
 */
export function potrivireCod(articoleJurnal, liniiOferta) {
  const oc = new Set((liniiOferta || []).map(l => codPotrivire(l.cod)).filter(Boolean))
  const j = (articoleJurnal || []).map(a => codPotrivire(a.cod)).filter(Boolean)
  if (!oc.size || !j.length) return null
  return Math.round(j.filter(c => oc.has(c)).length * 10000 / j.length) / 10000
}
export const potrivireSlaba = p => p == null || p < PRAG_POTRIVIRE

/**
 * previzualizareJurnal({ jurnal, fisier, amprenta, activ, articoleActive, liniiOferta, legare }) → tot ce vede omul înainte de „Confirm”:
 *   perioada, ultima zi cu lucrări, data raportului, articole / celule, rândurile legate și cele de verificat (din legare), celulele stricate,
 *   „mai vechi decât versiunea activă”, diferențele din trecut, potrivirea cu oferta, ce acceptări cere serverul și ce blochează trimiterea.
 * activ = versiunea activă (din fn_executie_jurnal_stare / _surse) sau null; articoleActive = articolele ei (surse.jurnal.articole).
 */
export function previzualizareJurnal({ jurnal, fisier, amprenta, activ = null, articoleActive = [], liniiOferta = [], legare = null }) {
  const { articole, rotunjite } = articolePentruServer(jurnal)
  const z = zileJurnal(articole)
  const dataRaport = jurnal?.antet?.data_raportului || null
  const blocaje = []
  if (!articole.length) blocaje.push('jurnalul nu are niciun articol citit')
  if (articole.length > MAX_ARTICOLE) blocaje.push(`jurnalul are ${articole.length} articole (cel mult ${MAX_ARTICOLE} într-o confirmare)`)
  if (z.celule > MAX_CELULE) blocaje.push(`jurnalul are ${z.celule} celule cu cantități (cel mult ${MAX_CELULE} într-o confirmare)`)
  if (activ && activ.amprenta && activ.amprenta === amprenta) blocaje.push('acest fișier este deja versiunea activă a jurnalului')
  const maiVeche = !!activ && ((z.ultima_zi == null && activ.ultima_zi != null) || (z.ultima_zi != null && activ.ultima_zi != null && z.ultima_zi < activ.ultima_zi)
    || (dataRaport != null && activ.data_raport != null && dataRaport < activ.data_raport))
  const diferente = activ ? diferenteTrecut(articoleActive, articole, activ.ultima_zi) : []
  const potrivire = potrivireCod(articole, liniiOferta)
  const rez = legare?.rezumat || null
  const probleme = (jurnal?.probleme || []).length
  const stricate = articole.reduce((s, a) => s + (a.incert || []).length, 0)
  return {
    fisier, amprenta, data_raport: dataRaport, prima_zi: z.prima_zi, ultima_zi: z.ultima_zi, celule: z.celule, articole: articole.length,
    legate: rez ? (rez.pozitie || 0) + (rez.cod_cantitate || 0) : null, de_verificat: rez ? rez.de_verificat || 0 : null,
    stadii_de_verificat: legare ? (legare.stadii || []).filter(s => s.nivel === 'de_verificat').length : null,
    celule_stricate: stricate, probleme, avertismente: (jurnal?.avertismente || []).length, rotunjite,
    mai_veche: maiVeche, diferente, potrivire, potrivire_slaba: potrivireSlaba(potrivire), complet: jurnal?.complet === true && probleme === 0,
    cere: { mai_veche: maiVeche, diferente: diferente.length, probleme: !(jurnal?.complet === true && probleme === 0), potrivire: potrivireSlaba(potrivire) },
    blocaje, articolePayload: articole,
  }
}

/** acceptările bifate de om sunt suficiente pentru ce cere serverul? → lista a ce mai lipsește (gol = se poate trimite) */
export function lipsaAcceptari(prev, acc) {
  const l = []
  if (prev.cere.mai_veche && acc?.mai_veche !== true) l.push('confirmați că vreți să încărcați un fișier MAI VECHI decât versiunea activă')
  if (prev.cere.diferente > 0 && acc?.diferente !== true) l.push(`confirmați cele ${prev.cere.diferente} diferențe de cantitate din zilele deja încărcate`)
  if (prev.cere.probleme && acc?.probleme !== true) l.push('confirmați că acceptați jurnalul citit cu probleme')
  if (prev.cere.potrivire && !String(acc?.potrivire_motiv || '').trim()) l.push('jurnalul se potrivește slab cu oferta proiectului: scrieți de ce îl încărcați totuși')
  return l
}

/** p_date pentru fn_executie_jurnal_confirma (acceptările DOAR cele cerute; diferențele ca număr exact, cum le verifică serverul) */
export function payloadJurnal(prev, acc, jurnal) {
  return {
    fisier_nume: String(prev.fisier || 'jurnal.xlsx').slice(0, 300), amprenta: prev.amprenta, versiune_cititor: jurnal?.versiune || VERSIUNE_JURNAL,
    data_raport: prev.data_raport, prima_zi: prev.prima_zi, ultima_zi: prev.ultima_zi, complet: jurnal?.complet === true, probleme: (jurnal?.probleme || []).length,
    acceptari: {
      ...(prev.cere.mai_veche ? { mai_veche: acc?.mai_veche === true } : {}),
      ...(prev.cere.diferente > 0 ? { diferente: acc?.diferente === true ? prev.cere.diferente : 0 } : {}),
      ...(prev.cere.probleme ? { probleme: acc?.probleme === true } : {}),
      ...(prev.cere.potrivire ? { potrivire_motiv: String(acc?.potrivire_motiv || '').trim().slice(0, 2000) || null } : {}),
    },
    articole: prev.articolePayload,
  }
}

// ───────────────────────────── OFERTA DOCLIB ─────────────────────────────

/**
 * previzualizareOferta(fisiere, { ofertaExistenta, devizeExistente }) — fisiere = [{ nume, amprenta, oferta | eroare }] (un .xls pe deviz);
 * ofertaExistenta / devizeExistente = surse.oferta / surse.devize (fn_executie_jurnal_surse).
 * → { devize, total_general, total_directe, total_articole, nereconciliate, dubluri, erori, obiecte: [{ obiect_cod, obiect_k, devize, linii,
 *     amprente, confirmat_deja, are_oferta_veche, cere_inlocuire, lot_activ, incomplet, blocaje }], blocaje, probleme }
 * Reguli: un fișier necitit blochează (se scoate din selecție); același fișier de două ori se folosește o dată (notat); același deviz în două
 * fișiere blochează; un articol fără cantitate / valoare / UM nu se poate scrie (blochează); un deviz nereconciliat se poate confirma DOAR cu
 * accept explicit cu motiv (serverul îl cere); peste 5.000 de linii pe obiect = blocaj (limita RPC-ului bazei).
 */
export function previzualizareOferta(fisiere, { ofertaExistenta = [], devizeExistente = [] } = {}) {
  const erori = [], dubluri = [], probleme = []
  const vazuteF = new Map(), vazuteD = new Map(), bune = []
  for (const f of fisiere || []) {
    if (f.eroare || !f.oferta) { erori.push({ fisier: f.nume, motiv: f.eroare || 'fișier necitit' }); continue }
    if (vazuteF.has(f.amprenta)) { dubluri.push({ fisier: f.nume, motiv: `același conținut ca „${vazuteF.get(f.amprenta)}” — se folosește o singură dată` }); continue }
    vazuteF.set(f.amprenta, f.nume)
    const kd = cheieClient(f.oferta.obiect_cod, f.oferta.deviz_cod, '', null)
    if (vazuteD.has(kd)) { dubluri.push({ fisier: f.nume, motiv: `devizul ${f.oferta.deviz_cod} (obiectul ${f.oferta.obiect_cod || '—'}) e și în „${vazuteD.get(kd)}”`, blocheaza: true }); continue }
    vazuteD.set(kd, f.nume)
    bune.push(f)
  }
  const blocaje = []
  if (erori.length) blocaje.push(`${erori.length} fișiere nu au putut fi citite — scoateți-le din selecție sau corectați-le`)
  if (dubluri.some(d => d.blocheaza)) blocaje.push('același deviz apare în două fișiere — păstrați unul singur')
  const peObiect = new Map()
  for (const f of bune) {
    const k = parteCheie(f.oferta.obiect_cod)
    if (!peObiect.has(k)) peObiect.set(k, { obiect_cod: f.oferta.obiect_cod, obiect_nume: f.oferta.obiect_nume, obiect_k: k, fisiere: [] })
    peObiect.get(k).fisiere.push(f)
  }
  const confirmate = new Set((ofertaExistenta || []).filter(r => r.confirmat).map(r => parteCheie(r.obiect_cod)))
  const existente = new Set((ofertaExistenta || []).map(r => parteCheie(r.obiect_cod)))
  let totalGeneral = 0, totalDirecte = 0, totalArticole = 0, nrDevize = 0, generalComplet = true
  const nereconciliate = []
  const obiecte = [...peObiect.values()].map(o => {
    const bl = []
    if (!o.obiect_k) bl.push('devizele nu au „Obiectul:” citit — nu se pot scrie')
    const devize = o.fisiere.map(f => {
      const of = f.oferta
      const linii = of.articole.map(articolOfertaPentruRpcBaza).map(l => ({
        ...l, cantitate: eNumar(l.cantitate) ? r6(l.cantitate) : null, valoare: eNumar(l.valoare) ? r6(l.valoare) : null,
        pret_unitar: eNumar(l.pret_unitar) ? r6(l.pret_unitar) : null,
      }))
      const fara = linii.filter(l => l.cantitate == null || l.valoare == null || (l.tip_rand === 'articol' && !String(l.um || '').trim()) || !String(l.cod || '').trim())
      if (fara.length) bl.push(`devizul ${of.deviz_cod}: ${fara.length} articole fără cantitate / valoare / UM / simbol (${fara.slice(0, 5).map(l => l.nr).join(', ')}) — nu se pot scrie`)
      if (!linii.length) bl.push(`devizul ${of.deviz_cod} nu are niciun articol`)
      const suma = r6(linii.reduce((s, l) => s + (l.valoare ?? 0), 0))
      const c = of.control || {}
      const complet = of.complet === true
      if (!complet) nereconciliate.push({ fisier: f.nume, deviz_cod: of.deviz_cod, probleme: (of.probleme || []).length, prima: of.probleme?.[0]?.motiv || null })
      nrDevize++
      totalArticole += suma
      if (eNumar(c.total_general)) totalGeneral += c.total_general; else generalComplet = false
      if (eNumar(c.total_directe?.total)) totalDirecte += c.total_directe.total; else generalComplet = false
      const alte = (c.alte || []).reduce((s, x) => s + (eNumar(x.valoare) ? x.valoare : 0), 0)
      return {
        fisier: f.nume, deviz_cod: of.deviz_cod, deviz_nume: of.deviz_nume, capitol: of.capitol, linii, suma,
        rpc: {
          obiect_cod: of.obiect_cod, deviz_cod: of.deviz_cod, deviz_nume: of.deviz_nume || null, fisier_nume: String(f.nume).slice(0, 300), fisier_amprenta: f.amprenta,
          articole: linii.length, valoare_articole: suma,
          total_directe: eNumar(c.total_directe?.total) ? r6(c.total_directe.total) : null, alte_directe: (c.alte || []).length ? r6(alte) : null,
          indirecte: eNumar(c.indirecte?.valoare) ? r6(c.indirecte.valoare) : null, profit: eNumar(c.profit?.valoare) ? r6(c.profit.valoare) : null,
          total_general: eNumar(c.total_general) ? r6(c.total_general) : null, complet, probleme: (of.probleme || []).length,
        },
      }
    })
    const linii = devize.flatMap(d => d.linii)
    if (linii.length > MAX_LINII_OBIECT) bl.push(`obiectul ${o.obiect_cod} are ${linii.length} articole (cel mult ${MAX_LINII_OBIECT} într-o confirmare)`)
    return {
      obiect_cod: o.obiect_cod, obiect_nume: o.obiect_nume, obiect_k: o.obiect_k, devize, linii: linii.length,
      amprente: devize.map(d => d.rpc.fisier_amprenta), incomplet: devize.some(d => !d.rpc.complet || d.rpc.probleme > 0),
      // obiectul are deja ofertă CONFIRMATĂ → RPC-ul bazei cere „înlocuiește” explicit (și îl refuză fără ofertă confirmată); rândurile vechi
      // neconfirmate (calea veche) se mută în istoric fără „înlocuiește”
      confirmat_deja: confirmate.has(o.obiect_k), are_oferta_veche: existente.has(o.obiect_k) && !confirmate.has(o.obiect_k),
      cere_inlocuire: confirmate.has(o.obiect_k),
      lot_activ: (devizeExistente || []).some(d => parteCheie(d.obiect_cod) === o.obiect_k), blocaje: bl,
    }
  }).sort((a, b) => String(a.obiect_cod).localeCompare(String(b.obiect_cod), 'ro', { numeric: true }))
  for (const o of obiecte) for (const b of o.blocaje) blocaje.push(b)
  return {
    devize: nrDevize, obiecte, erori, dubluri, nereconciliate, probleme,
    total_general: generalComplet ? rot2(totalGeneral) : null, total_general_partial: rot2(totalGeneral),
    total_directe: generalComplet ? rot2(totalDirecte) : null, total_articole: rot2(totalArticole),
    incomplet: nereconciliate.length > 0, blocaje,
  }
}

/** amprenta lotului unui obiect = sha256(amprentele fișierelor, sortate, unite cu „\n”) — aceeași formulă ca pe server */
export async function amprentaLot(amprente, sha256Hex) {
  const s = [...amprente].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join('\n')
  return sha256Hex(new TextEncoder().encode(s))
}

/** cererea pentru fn_executie_jurnal_oferta_confirma, pe UN obiect */
export const payloadOfertaObiect = (o, { amprenta, inlocuieste, motiv }) => ({
  p_amprenta: amprenta, p_linii: o.devize.flatMap(d => d.linii), p_devize: o.devize.map(d => d.rpc), p_inlocuieste: inlocuieste === true,
  p_motiv: o.incomplet ? (String(motiv || '').trim().slice(0, 2000) || null) : null,
})

// ───────────────────────── SURSELE COMPARAȚIEI ─────────────────────────

/**
 * Din răspunsul fn_executie_jurnal_surse → intrările lui comparaLaData / legaJurnalOferta (jurnalOferta.js):
 *   oferte   = rândurile ofertei din bază, grupate pe deviz (cheia = cea din BD); totalurile devizului (factorul) când oferta a venit din Doclib;
 *              oferta încărcată pe calea veche (.docx) nu are totalurile → factor necunoscut, devizul considerat citit (nu avem alt semnal);
 *   jurnal   = versiunea activă, în forma cititorului (grupurile refăcute din articole);
 *   situatii = situațiile detaliate active, pe deviz și lună (liniile cu cheia articolului din bază se leagă direct pe cheie);
 *   modificari = baza − oferta pe cheie (NR / NCS / AA), în UM-ul bazei; tipul: AA dacă baza are un act adițional, altfel semnul (− NR, + NCS).
 */
export function sursePentruComparatie(s) {
  const devizInfo = new Map((s?.devize || []).map(d => [cheieClient(d.obiect_cod, d.deviz_cod, '', null), d]))
  const peDeviz = new Map()
  for (const r of s?.oferta || []) {
    const k = cheieClient(r.obiect_cod, r.deviz_cod, '', null)
    if (!peDeviz.has(k)) peDeviz.set(k, [])
    peDeviz.get(k).push(r)
  }
  const oferte = [...peDeviz.entries()].map(([k, rs]) => {
    const d = devizInfo.get(k)
    const f = rs[0]
    const o = {
      obiect_cod: f.obiect_cod, obiect_nume: f.obiect_nume, deviz_cod: f.deviz_cod, deviz_nume: f.deviz_nume, capitol: capitolDin(f.deviz_nume),
      fisier: d?.fisier_nume || null, sursa_totaluri: d ? 'doclib' : 'fara',
      articole: rs.map(r => ({ cheie: r.cheie, obiect_cod: r.obiect_cod, obiect_nume: r.obiect_nume, deviz_cod: r.deviz_cod, deviz_nume: r.deviz_nume, nr: r.nr,
        cod: r.cod, denumire: r.denumire, um: r.um, cantitate: eNumar(Number(r.cantitate)) && r.cantitate != null ? Number(r.cantitate) : null,
        pret_unitar: r.pret_unitar != null ? Number(r.pret_unitar) : null, valoare: r.valoare != null ? Number(r.valoare) : null, tip_rand: r.tip_rand })),
      complet: d ? d.complet === true && Number(d.probleme) === 0 : true,
      factor: d && d.factor != null ? Number(d.factor) : null,
      control: d && d.factor != null ? { total_general: Number(d.total_general), articole: { total: Number(d.suma_articole) } } : null,
    }
    return o
  })
  const j = s?.jurnal || null
  let jurnal = null
  if (j) {
    const articole = (j.articole || []).map(a => ({ ...a, zile: (a.zile || []).map(z => [z[0], Number(z[1])]), incert: a.incert || [], necitite: a.necitite || {} }))
    const grupuri = []
    const vazut = new Set()
    for (const a of articole) if (a.grup != null && !vazut.has(a.grup)) {
      vazut.add(a.grup)
      grupuri.push({ id: a.grup, rand: a.rand, obiect_text: a.obiect_text, obiect_nr: a.obiect_nr, stadiu_text: a.stadiu_text, deviz_cod: a.deviz_cod, capitol: a.capitol })
    }
    jurnal = { id: j.id, fisier: j.fisier_nume, articole, grupuri, complet: j.complet === true && Number(j.probleme) === 0, probleme: Array.from({ length: Number(j.probleme) || 0 }, () => ({ motiv: 'problemă la citirea fișierului' })),
      prima_zi: j.prima_zi, ultima_zi: j.ultima_zi, data_raport: j.data_raport }
  }
  const situatii = (s?.situatii || []).map(x => {
    const pd = new Map()
    for (const l of x.linii || []) {
      const k = parteCheie(l.deviz_cod)
      if (!pd.has(k)) pd.set(k, { deviz_cod: l.deviz_cod, luna: x.luna, an: x.an, linii: [] })
      pd.get(k).linii.push({ obiect_cod: l.obiect_cod, deviz_cod: l.deviz_cod, nr: l.nr, cod: l.cod, um: l.um, cantitate: l.cantitate != null ? Number(l.cantitate) : null,
        tip_rand: l.tip_rand, cheie: l.cheie || null })
    }
    return { eticheta: `situația ${x.nr_situatie}`, complet: true, devize: [...pd.values()] }
  })
  return { oferte, jurnal, situatii, modificari: modificariDinBaza(s?.baza, s?.oferta) }
}

/** modificările (bază − ofertă) pe cheie, în UM-ul bazei; cheile bazei fără rând în ofertă = articole noi (le arată comparația, fără articol) */
export function modificariDinBaza(baza, oferta) {
  const peCheie = new Map()
  for (const r of oferta || []) {
    if (!peCheie.has(r.cheie)) peCheie.set(r.cheie, [])
    peCheie.get(r.cheie).push(r)
  }
  const out = []
  for (const b of baza || []) {
    const rs = peCheie.get(b.cheie) || []
    const surse = b.surse || []
    if (b.um_incert) { out.push({ cheie: b.cheie, cantitate: null, tip: '?', um: b.um, motiv: 'UM ambiguu în bază' }); continue }
    let of = 0, sigur = true
    for (const r of rs) {
      const f = factorUm(r.um, b.um)
      if (f == null || r.cantitate == null) { sigur = false; break }
      of += Number(r.cantitate) * f
    }
    if (!sigur) { out.push({ cheie: b.cheie, cantitate: null, tip: '?', um: b.um, motiv: 'UM fără conversie sigură între ofertă și bază' }); continue }
    const delta = r6(Number(b.cantitate) - of)
    if (Math.abs(delta) <= 1e-9) continue
    const tip = surse.includes('act_aditional') ? 'AA' : delta < 0 ? 'NR' : 'NCS'
    out.push({ cheie: b.cheie, cantitate: delta, tip, um: b.um, fara_oferta: rs.length === 0 })
  }
  return out
}

/**
 * Valorile cu indirecte + profit: fiecare valoare directă × factorul devizului ei (total general / cheltuieli directe din articole). Un total
 * cu cel puțin un articol fără factor = null (necunoscut), nu o sumă parțială.
 */
export function totaluriCuIndirecte(rez, oferte) {
  const fac = new Map((oferte || []).map(o => [parteCheie(o.deviz_cod), o.factor]))
  const CAMPURI = ['valoare_revizuita', 'valoare_lucrata_in_limita', 'valoare_decontata', 'valoare_nefacturata']
  const val = (q, p) => (q == null || p == null ? 0 : q * p)
  const directe = r => ({
    valoare_revizuita: val(r.revizuit == null ? null : Math.max(0, r.revizuit), r.pret_unitar),
    valoare_decontata: val(r.decontat, r.pret_unitar),
    valoare_lucrata_in_limita: r.lucrat != null && !r.renuntat_lucrat && r.revizuit != null ? val(Math.min(r.lucrat, Math.max(0, r.revizuit)), r.pret_unitar) : 0,
    valoare_nefacturata: r.lucrat != null ? (r.valoare_nefacturata || 0) : 0,
  })
  const grup = cheie => {
    const m = new Map()
    for (const r of rez?.articole || []) {
      const id = cheie(r)
      if (!m.has(id)) m.set(id, { id, cunoscut: true, ...Object.fromEntries(CAMPURI.map(c => [c, 0])) })
      const t = m.get(id)
      if (r.incert) continue // aceleași reguli ca totalurile certe din comparație: articolele incerte nu intră
      const f = fac.get(parteCheie(r.deviz_cod))
      if (f == null) { t.cunoscut = false; continue }
      const d = directe(r)
      for (const c of CAMPURI) t[c] += d[c] * f
    }
    return new Map([...m.entries()].map(([k, t]) => [k, t.cunoscut ? { ...t, ...Object.fromEntries(CAMPURI.map(c => [c, rot2(t[c])])) } : { id: k, cunoscut: false }]))
  }
  return {
    pe_tronson: grup(r => parteCheie(r.obiect_cod)),
    pe_tip_lucrare: grup(r => String(r.tip_lucrare || '')),
    proiect: grup(() => 'proiect').get('proiect') || null,
    devize_fara_factor: [...new Set((rez?.articole || []).filter(r => fac.get(parteCheie(r.deviz_cod)) == null).map(r => r.deviz_cod))],
  }
}

// ───────────────────── TRIMITEREA: rezultat necunoscut (L05) ─────────────────────

/**
 * Refuzurile date de RPC ÎNAINTEA căutării cheii (jurnal) / a lotului (ofertă): nu dovedesc nimic despre o încercare anterioară (ex. dreptul
 * retras între timp). Orice alt refuz vine DUPĂ căutare → dovedește că cheia / lotul nu era scris (altfel răspunsul ar fi fost „deja”).
 */
export const REFUZ_INAINTE_DE_CHEIE = new Set(['autentificare', 'parametri', 'acceptari_forma', 'zi_forma', 'drept'])

/**
 * rezultatTrimitere(r) — răspunsul unui apel RPC (sau excepția lui) → { stare, ... }:
 *   'ok'        = scris acum sau deja (data.deja);
 *   'scris'     = cheia / lotul există cu ALT conținut (o încercare anterioară a scris ceva) — nu se retrimite;
 *   'fisier'    = fișierul e deja confirmat pe proiect (de altă cerere) — scris, dar nu de aceasta;
 *   'refuz'     = refuz după căutarea cheii: nimic scris cu această cheie (dovedit);
 *   'nedovedit' = refuz înaintea căutării cheii (drept, formă): rezultatul unei încercări anterioare rămâne necunoscut;
 *   'necunoscut'= rețea / 5xx / excepție: s-ar putea să fi fost scris (L05) — se retrimite IDENTIC (aceeași cheie) sau se verifică.
 * `clasifica` = clasificaEroare din incarcareLogica.js (4xx sau SQLSTATE = determinist).
 */
export function rezultatTrimitere(r, clasifica) {
  if (!(r instanceof Error) && r && !r.error) return { stare: 'ok', data: r.data }
  const c = clasifica(r)
  if (c.tip === 'necunoscut') return { stare: 'necunoscut', mesaj: c.mesaj }
  const hint = r?.error?.hint || null
  const err = r?.error || {}
  if (hint === 'cheie_alt_continut' || hint === 'lot_alt_continut') return { stare: 'scris', mesaj: mesajRefuzJurnal(err), hint }
  if (hint === 'fisier_deja') return { stare: 'fisier', mesaj: mesajRefuzJurnal(err), hint }
  if (!hint || REFUZ_INAINTE_DE_CHEIE.has(hint)) return { stare: 'nedovedit', mesaj: mesajRefuzJurnal(err), hint }
  return { stare: 'refuz', mesaj: mesajRefuzJurnal(err), hint }
}

/**
 * Registrul intenției în browser (L05): înainte de trimitere se scrie { cheie, amprenta, fisier, la } pe cheia proiectului și se RECITEȘTE
 * (scriere nereușită = nu se trimite); intrarea iese doar la un rezultat dovedit (ok / scris / fișier deja confirmat / refuz după cheie).
 * Așa, după o reîncărcare a paginii, confirmarea cu rezultat necunoscut nu se pierde: același fișier refolosește ACEEAȘI cheie.
 */
export const cheieRegistruJurnal = pid => `gazpet.rd.jurnal.intentie.${pid}`
export function citesteIntentie(storage, k) {
  try {
    const v = JSON.parse(storage?.getItem(k) || 'null')
    return v && typeof v.cheie === 'string' && /^[0-9a-f-]{36}$/.test(v.cheie) && /^[0-9a-f]{64}$/.test(String(v.amprenta || '')) ? v : null
  } catch { return null }
}
export function scrieIntentie(storage, k, v) {
  try {
    storage.setItem(k, JSON.stringify(v))
    const x = citesteIntentie(storage, k)
    return !!x && x.cheie === v.cheie && x.amprenta === v.amprenta
  } catch { return false }
}
export function stergeIntentie(storage, k) { try { storage?.removeItem(k) } catch { /* nimic de făcut: intrarea rămâne, se lămurește la următoarea trimitere */ } }

/** mesajul pentru om al unui refuz al RPC-urilor 20270402a (codul stabil vine în `hint`) */
export function mesajRefuzJurnal(err) {
  const h = err?.hint || ''
  const d = (() => { try { return err?.details ? JSON.parse(err.details) : err?.detail ? JSON.parse(err.detail) : null } catch { return null } })()
  const M = {
    drept: 'Nu aveți drept de confirmare pe Rest de decontat pentru acest proiect.',
    conflict: 'Între timp altcineva a confirmat o altă versiune a jurnalului. Reîncărcați pagina și comparați din nou.',
    fisier_deja: 'Acest fișier de jurnal a fost deja confirmat pe proiect.',
    cheie_alt_continut: 'Cererea a fost deja folosită pentru alt conținut. Alegeți din nou fișierul.',
    mai_veche: 'Fișierul e mai vechi decât versiunea activă: confirmați explicit că vreți să-l încărcați.',
    diferente: `Cantitățile din zilele deja încărcate diferă${d?.diferente != null ? ` (${d.diferente} celule)` : ''}: confirmați diferențele.`,
    potrivire: 'Jurnalul se potrivește slab cu oferta proiectului: scrieți motivul pentru care îl încărcați.',
    probleme: 'Jurnalul nu a fost citit complet: confirmați explicit că îl acceptați așa.',
    zile_declarate: 'Zilele calculate nu corespund — reîncărcați fișierul.',
    lot_alt_continut: 'Aceleași fișiere au fost deja confirmate cu alt conținut.',
    incomplet_fara_motiv: 'Un deviz nu e reconciliat: scrieți motivul pentru care îl acceptați.',
    amprenta_lot: 'Fișierele trimise nu corespund lotului — alegeți din nou fișierele.',
    deviz_linii: 'Articolele nu corespund totalurilor devizelor — reîncărcați fișierele.',
  }
  return M[h] || err?.message || 'Refuz'
}
