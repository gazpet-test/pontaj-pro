// ════════════════════════════════════════════════════════════════
// ctcGenerareSudura.js — logica PURĂ a generatoarelor „Tabel de execuție a sudurilor” și „Buletin de examinare vizuală (VT)” din ERP, pe tronson
// (decizia owner-ului 07.12.2026: ce lipsește din carte se generează din ERP FĂRĂ semnături; documentul iese cu rubricile goale și se semnează pe hârtie).
// Fără React și fără Supabase: testată cu vitest (ctcGenerareSudura.test.js). Citirea = ctcGenerareSuduraDb.js, PDF-ul = ctcGenerareSuduraPdf.js.
//   * nimic inventat (L18): o valoare pe care ERP nu o are rămâne celulă GOALĂ; o sursă care nu s-a putut citi (fără drept / eroare) se spune ca „necitit”,
//     nu ca „lipsă” — rezumatul lipsurilor le deosebește și se arată în ecran ÎNAINTE de generare;
//   * nimic nu dispare tăcut (L12): sudurile anulate, rândurile NDT fără sudură în ERP și cele cu cod necitit se numără în rezumat;
//   * starea NDT pe sudură = starePeSudura din src/lib/izoNdt.js (aceeași definiție ca Izometria, L19), numărul tronsonului = tronsonNrDinCod (regula serverului);
//   * datele se afișează cu dataRo (text ISO, fără new Date('AAAA-LL-ZZ'), L17).
// Buletinul VT are, din 29.12.2026, macheta responsabilului CTC (secțiunea 8): rândurile din pachetele de lansare, coloanele 3–5 goale implicit.
// ════════════════════════════════════════════════════════════════
import { starePeSudura, dataRo, afisareCodSudura, normalizeazaRandBuletin, normalizeazaMetoda, etichetaRemediere } from '../lib/izoNdt.js'
import { cheieSudura } from '../lib/izoSudura.js'
import { tronsonNrDinCod, cheieDinServer } from '../izoBuletineNdtLogica.js'
import { esteProba } from './ctcUtil.js'
import { estePozitieIzolatie, TIP_IZOLATIE, citesteDimensiune } from './ctcGenerareIzolatie.js'
import { estePozitieProtectie, TIP_PROTECTIE } from './ctcGenerareProtectie.js'
import { tipMaterial, TIP_PVRC } from './ctcGenerarePvrc.js'
import { esteTabelSudori, TIP_SUDORI } from './ctcTabelSudori.js'
import { estePozitiePat, TIP_PAT } from './ctcGenerarePat.js'
import { tipPvlaLiber, TIPURI_PVLA_LIBER } from './ctcGenerarePvlaLiber.js'

export const TIPURI_GENERARE = {
  tabel_sudura: { titlu: 'Tabel de execuție a sudurilor', fisier: 'Tabel_executie_suduri' },
  buletin_vt: { titlu: 'Buletin de examinare vizuală a sudurilor', fisier: 'Buletin_examinare_vizuala' },
  // al treilea generator (ctcGenerareIzolatie.js): aceeași ciornă pe poziție, logica și PDF-ul proprii
  [TIP_IZOLATIE]: { titlu: 'PV verificare izolație', fisier: 'PV_verificare_izolatie' },
  [TIP_PROTECTIE]: { titlu: 'PV verificare protecție mecanică', fisier: 'PV_verificare_protectie_mecanica' },
  [TIP_PVRC]: { titlu: 'PVRC materiale', fisier: 'PVRC_materiale' },
  [TIP_SUDORI]: { titlu: 'Tabel sudori autorizați', fisier: 'Tabel_sudori_autorizati' },
  [TIP_PAT]: { titlu: 'PVLA pat de pământ mărunțit', fisier: 'PVLA_pat_pamant' },
  // PVLA cu texte pe rând (montaj fir conductă, tragere în gaura forată): titlul și fișierul din configurarea tipurilor (ctcGenerarePvlaLiber.js)
  ...Object.fromEntries(Object.entries(TIPURI_PVLA_LIBER).map(([k, c]) => [k, { titlu: c.titlu, fisier: c.fisier }])),
}
export const PREFIX_CIORNA = 'CIORNA_'
export const DIR_GENERAT = 'generat'

const txt = (v) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const areText = (v) => /\S/.test(txt(v))
// fără diacritice, litere mici, spațiu simplu (pentru recunoașterea pozițiilor după denumire)
export const normalizeazaDenumire = (s) => txt(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

// ── 1. ce poziție din carte se poate genera ──
// Tipul se recunoaște din DENUMIREA poziției (template-urile vechi nu au un cod de tip): „Tabel … sudur…” / „Buletin … vizual…” sau „Buletin … VT”.
// Doar pe pozițiile unui TRONSON (nu generale, nu probe de presiune): documentul e pe tronson.
const RE_TABEL = /\btabel(?:ul)?\b.*\bsudur/
const RE_BULETIN_VT = /\bbuletin(?:ul)?\b.*(?:\bvizual|\bvt\b)/
// un tabel / centralizator al buletinelor NDT NU e tabelul de execuție
const RE_NDT = /\b(?:ndt|nedistructiv\w*|radiograf\w*|ultrason\w*|pa-?ut|centralizator)\b/
export function tipGenerare(doc) {
  if (!doc) return null
  // pozițiile GENERALE (fără tronson): PVRC materiale (pe lot) și „Tabel sudori autorizați” (13.12.2026); restul generatoarelor sunt pe tronson
  if (!areText(doc.tronson)) return tipMaterial(doc.denumire_document) ? TIP_PVRC : esteTabelSudori(doc.denumire_document) ? TIP_SUDORI : null
  if (esteProba(doc.tronson)) return null
  const n = normalizeazaDenumire(doc.denumire_document)
  if (RE_BULETIN_VT.test(n)) return 'buletin_vt'
  if (RE_TABEL.test(n) && !RE_NDT.test(n)) return 'tabel_sudura'
  // după cele două de mai sus (o denumire care le potrivea păstrează tipul de dinainte)
  if (estePozitieIzolatie(doc.denumire_document)) return TIP_IZOLATIE
  if (estePozitieProtectie(doc.denumire_document)) return TIP_PROTECTIE
  if (estePozitiePat(doc.denumire_document)) return TIP_PAT
  const liber = tipPvlaLiber(doc.denumire_document)
  if (liber) return liber
  return null
}

// ── 2. tronsonul din Execuție pentru eticheta poziției ──
// Propunere, NU decizie: cod identic (fără majuscule / spații de capăt) sau același număr de tronson („T3”, „TR 3”, „Tronson 3”) pe EXACT un tronson
// al proiectului. Altfel null (utilizatorul alege din listă). Ecranul arată mereu tronsonul ales și îl tipărește în antet.
const nrDinEticheta = (e) => {
  const s = normalizeazaDenumire(e)
  const m = s.match(/^tronson(?:ul)?\s*(?:nr\.?\s*)?([0-9]{1,3})(?:\s|$)/)
  return m ? Number(m[1]) : tronsonNrDinCod(e)
}
export function propuneTronson(eticheta, tronsoane) {
  const lista = Array.isArray(tronsoane) ? tronsoane : []
  const e = txt(eticheta).toUpperCase()
  if (!e) return { tronson: null, motiv: 'poziția nu are tronson' }
  const exact = lista.filter(t => txt(t.cod).toUpperCase() === e)
  if (exact.length === 1) return { tronson: exact[0], motiv: 'cod identic' }
  if (exact.length > 1) return { tronson: null, motiv: 'mai multe tronsoane cu același cod' }
  const n = nrDinEticheta(eticheta)
  if (n == null) return { tronson: null, motiv: 'eticheta nu are număr de tronson' }
  const dupaNr = lista.filter(t => tronsonNrDinCod(t.cod) === n)
  if (dupaNr.length === 1) return { tronson: dupaNr[0], motiv: 'același număr de tronson' }
  return { tronson: null, motiv: dupaNr.length ? 'mai multe tronsoane cu același număr' : 'niciun tronson cu acest număr în proiect' }
}

// ── 3. ciorna pe poziție: când se poate scrie și ce înlocuiește ──
export const esteCiornaGenerata = (doc, carteId) => !!doc && doc.sursa === 'upload' && doc.fisier_bucket === 'ctc-documente' && doc.referinta_id == null
  && typeof doc.fisier_path === 'string' && doc.fisier_path.startsWith(`carte-${carteId}/${DIR_GENERAT}/${doc.id}_`)
// { permis, inlocuieste, motiv }. Doar pe sursa veche „upload” (pozițiile legate de registru / buletine / probe nu se ating), doar fără fișier sau peste
// propria ciornă generată; un document încărcat de om sau o poziție verificată / N/A nu se înlocuiesc (se scoate întâi, explicit, din ecran).
export function decizieCiorna(doc, carteId) {
  if (!doc) return { permis: false, motiv: 'Poziția nu mai există.' }
  if (doc.status === 'na') return { permis: false, motiv: 'Poziția e marcată „N/A”: reactiveaz-o întâi.' }
  if (doc.status === 'verificat') return { permis: false, motiv: 'Poziția e marcată „verificat”: scoate întâi bifa de verificare.' }
  if (doc.sursa !== 'upload' || doc.referinta_id != null) return { permis: false, motiv: 'Poziția e legată de un document din alt registru (buletin / probă / registru): nu se înlocuiește cu o ciornă.' }
  if (!doc.fisier_path) return doc.status === 'lipsa' ? { permis: true, inlocuieste: false } : { permis: false, motiv: 'Starea poziției nu se potrivește cu fișierul (reîncarcă pagina).' }
  if (esteCiornaGenerata(doc, carteId) && doc.status === 'incarcat') return { permis: true, inlocuieste: true }
  return { permis: false, motiv: 'Poziția are deja un document încărcat (nu e o ciornă generată din ERP). Scoate-l întâi dacă vrei ciorna.' }
}
export function caleCiorna(carteId, docId, tip, unic) {
  return `carte-${carteId}/${DIR_GENERAT}/${docId}_${tip}_${unic}.pdf`
}
export function numeCiorna(tip, tronsonCod) {
  const slug = txt(tronsonCod).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'tronson'
  return `${PREFIX_CIORNA}${TIPURI_GENERARE[tip].fisier}_${slug}.pdf`
}

// ── 4. valorile, pentru afișare ──
const numarRo = (v) => {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString('ro-RO', { maximumFractionDigits: 2, useGrouping: false }) : null
  return /^[0-9]+(?:\.[0-9]+)?$/.test(String(v)) ? String(v).replace('.', ',') : null   // numeric venit ca text din PostgREST: aceeași valoare, virgulă RO
}
const ETICHETA_REZULTAT = { acceptat: 'acceptat', respins_fara_refacere: 'respins' }
export const etichetaExecutie = (rem) => (Number(rem) === 0 ? 'inițială' : Number(rem) === 1 ? 'R' : `R${rem}`)
const etichetaBuletin = (v) => [txt(v?.numar), dataRo(v?._dataBuletin)].filter(Boolean).join('/')
// starea unei metode pe sudură → text de document; conflictul (date / rezultate contradictorii în arhivă) NU se rezolvă aici: „de verificat”
function textMetoda(m, s) {
  if (!s || s.stare === 'lipsa') return null
  if (s.stare === 'conflict' || !s.valabil) return `${m}: de verificat în arhiva NDT`
  const b = etichetaBuletin(s.valabil)
  return `${m}${b ? ' ' + b : ''}: ${ETICHETA_REZULTAT[s.stare] || s.stare}`
}
const ordineSudura = (a, b) => (a.nr - b.nr) || (txt(a.sufix) < txt(b.sufix) ? -1 : txt(a.sufix) > txt(b.sufix) ? 1 : 0) || (a.sudura_id - b.sudura_id)

// ── 5. starea NDT a tronsonului (buletinele CONFIRMATE + rândurile lor), cu remedierea păstrată ──
// Același filtru ca randuriPentruStare (Izometrie), dar cu coloana `remediere` (20270120a) transmisă la starePeSudura (istoricul pe remedieri).
export function ndtPeTronson(buletine, randuri, tronsonNr) {
  const peId = new Map((buletine || []).filter(b => b?.stare === 'confirmat').map(b => [String(b.id), b]))
  const intrari = [], necitite = [], altTronson = []
  for (const r of randuri || []) {
    const b = peId.get(String(r?.buletin_id))
    if (!b) continue   // rândul unui buletin neconfirmat / din altă listă: nu intră (citirea cere doar confirmatele)
    if (r.stare_cod !== 'ok' || !Number.isInteger(r.tronson_nr) || !Number.isInteger(r.nr)) { necitite.push(r); continue }
    if (tronsonNr != null && r.tronson_nr !== tronsonNr) { altTronson.push(r); continue }
    intrari.push({ tronson: r.tronson_nr, nr: r.nr, sufix: r.sufix || '', refacuta: r.refacuta === true, remediere: r.remediere,
      metoda: b.metoda, numar: b.numar, data_buletin: b.data_buletin, data_inspectie: r.data_inspectie, rezultat: r.rezultat, buletin_id: b.id, buletin_stare: b.stare })
  }
  const stare = starePeSudura(intrari, { metode: [] })
  return { stare, necitite, altTronson, ignorate: stare.ignorate }
}

// ── 6. fotografia → rândurile documentelor + lipsurile ──
// f = { tronson: {id, cod}, suduri (fn_ctc_sudori_propune), executii (ctc_sudura_executii active), verificare (fn_ctc_sudori_verificare), sudori
//       (ctc_sudura_sudori active), poansoane, proceduri, izo: { stare, mesaj, dosar, tevi, capete, bucati }, ndt: { stare, mesaj, buletine, randuri } }
// stare a surselor opționale: 'ok' | 'fara_drept' | 'eroare' (necitit ≠ gol)
const MOTIV_SURSA = { fara_drept: 'contul nu are drept de citire', eroare: 'citirea a eșuat' }
const necititDin = (sursa, ce) => (sursa?.stare === 'ok' ? null : `${ce}: ${MOTIV_SURSA[sursa?.stare] || 'necitit'}${sursa?.mesaj ? ` (${sursa.mesaj})` : ''}`)

export function construiesteRanduri(f) {
  const tn = tronsonNrDinCod(f?.tronson?.cod)
  const toate = (f?.suduri || []).filter(s => s.tronson_id === f?.tronson?.id)
  const anulate = toate.filter(s => s.stare_sudura === 'anulata').length
  const suduri = toate.filter(s => s.stare_sudura !== 'anulata').sort(ordineSudura)
  const peSudura = (lista, cheie = 'sudura_id') => { const m = new Map(); for (const x of lista || []) { const k = x[cheie]; if (!m.has(k)) m.set(k, []); m.get(k).push(x) } return m }
  const executii = peSudura((f?.executii || []).filter(e => e.stare === 'activa'))
  const verificare = peSudura(f?.verificare || [], 'executie_id')
  const sudoriEx = peSudura((f?.sudori || []).filter(s => s.stare === 'activa'), 'executie_id')
  const poansoane = new Map((f?.poansoane || []).map(p => [p.id, p]))
  const proceduri = new Map((f?.proceduri || []).map(p => [p.id, p]))
  const izoOk = f?.izo?.stare === 'ok', ndtOk = f?.ndt?.stare === 'ok'
  const dosar = izoOk ? new Map((f.izo.dosar || []).map(d => [d.sudura_id, d])) : new Map()
  const tevi = izoOk ? new Map((f.izo.tevi || []).map(t => [t.id, t])) : new Map()
  const capete = izoOk ? peSudura((f.izo.capete || []).filter(c => c.activ !== false)) : new Map()
  const bucati = izoOk ? new Map((f.izo.bucati || []).map(b => [b.id, b])) : new Map()
  const ndt = ndtOk && tn != null ? ndtPeTronson(f.ndt.buletine, f.ndt.randuri, tn) : null
  const folositeNdt = new Set()

  const randuri = suduri.map(s => {
    const cheie = tn != null ? cheieSudura({ tronson: tn, nr: s.nr, sufix: s.sufix || '' }) : null
    const exs = (executii.get(s.sudura_id) || []).slice().sort((a, b) => a.remediere - b.remediere)
    const e0 = exs.find(e => e.remediere === 0) || null
    const d = dosar.get(s.sudura_id) || null
    // indicativul: cel din ERP (cheia canonică a tronsonului), altfel numărul sudurii cu tronsonul (fără număr de tronson în cod)
    const indicativ = cheie ? afisareCodSudura(cheie) : `${txt(f?.tronson?.cod)} S${s.nr}${s.sufix || ''}`
    // seriile țevilor: sudura de teren = capetele amonte / aval (registrul bucăților); sudura din dosar = seria țevii din rândul schemei
    let serii = null
    const cs = (capete.get(s.sudura_id) || []).slice().sort((a, b) => (a.parte === 'amonte' ? -1 : 1) - (b.parte === 'amonte' ? -1 : 1))
    if (cs.length) {
      const parti = cs.map(c => bucati.get(c.bucata_id)?.serie).filter(areText).map(txt)
      serii = parti.length ? parti.join(' / ') : null
    } else if (d && areText(d.serie_teava)) serii = txt(d.serie_teava)
    // dimensiunea: corectura CTC pe execuția inițială (Ø / grosime), altfel textul „dimensiune” al țevii legate din pachetul de lansare (neschimbat)
    let dimensiune = null
    const dia = numarRo(e0?.diametru_ctc_mm), gr = numarRo(e0?.grosime_ctc_mm)
    if (dia || gr) dimensiune = [dia ? `Ø${dia}` : null, gr ? `g ${gr}` : null].filter(Boolean).join(' × ') + ' mm'
    else if (d?.teava_id != null && areText(tevi.get(d.teava_id)?.dimensiune)) dimensiune = txt(tevi.get(d.teava_id).dimensiune)
    // data execuției inițiale: CTC, altfel data din Izometrie (teren); dosarul nu are dată
    const dataIsoExec = e0?.data_executie || s.data_sudura || null
    const data = dataRo(dataIsoExec)
    // sudorii confirmați pe execuția inițială (titularul întors de verificare) + poansoanele lor din registru; altfel celula de poanson din schemă
    const vs = e0 ? (verificare.get(e0.id) || []).filter(v => v.sudor_id != null && areText(v.titular)) : []
    const sudori = vs.length ? [...new Set(vs.map(v => txt(v.titular)))].join('; ') : null
    const coduri = e0 ? (sudoriEx.get(e0.id) || []).map(x => poansoane.get(x.poanson_id)?.cod).filter(areText) : []
    const poanson = coduri.length ? [...new Set(coduri)].join(', ') : (areText(s.poanson_brut) ? txt(s.poanson_brut) : null)
    const p = e0?.procedura_id != null ? proceduri.get(e0.procedura_id) : null
    const wps = p ? `${txt(p.tip).toUpperCase()} ${txt(p.numar)}${areText(p.revizie) ? ' rev. ' + txt(p.revizie) : ''}` : null
    // NDT pe metode (fără VT) + VT separat
    let ndtText = null, vt = null, vtStare = null, remNdt = [], ndtConflict = false
    if (ndt && cheie) {
      const st = ndt.stare.suduri[cheie]
      if (st) {
        folositeNdt.add(cheie)
        const m = Object.keys(st.metode).filter(x => x !== 'VT').sort()
        ndtText = m.map(x => textMetoda(x, st.metode[x])).filter(Boolean).join('; ') || null
        ndtConflict = m.some(x => st.metode[x].stare === 'conflict')
        const sv = st.metode.VT
        if (sv && sv.stare !== 'lipsa') { vtStare = sv.stare; vt = sv.stare === 'conflict' || !sv.valabil ? null : { rezultat: ETICHETA_REZULTAT[sv.stare] || sv.stare, buletin: etichetaBuletin(sv.valabil) } }
        for (const x of Object.values(st.metode)) for (const r of x.istoric || []) if (r._remediere > 0) remNdt.push(r._remediere)
      }
    }
    // remedierile: execuțiile CTC (cu data lor), remedierea din indicativul schemei (dosar), remedierile din buletinele NDT — doar ce e în ERP
    const rem = new Map()
    for (const e of exs) if (e.remediere > 0) rem.set(e.remediere, dataRo(e.data_executie))
    if (d && Number(d.remediere) > 0 && !rem.has(Number(d.remediere))) rem.set(Number(d.remediere), null)
    for (const r of remNdt) if (!rem.has(r)) rem.set(r, null)
    const remedieri = rem.size ? [...rem.entries()].sort((a, b) => a[0] - b[0]).map(([r, dt]) => etichetaExecutie(r) + (dt ? ` (${dt})` : '')).join(', ') : null
    return { sudura_id: s.sudura_id, nr: s.nr, sufix: s.sufix || '', indicativ, serii, dimensiune, data, sudori, poanson, wps, ndt: ndtText, ndtConflict, vt, vtStare, remedieri,
      areExecutie: !!e0 }
  })
  // rândurile NDT ale tronsonului care nu au sudura în ERP (cheie fără sudură vie): numărate, nu ascunse
  const ndtFaraSudura = ndt ? Object.keys(ndt.stare.suduri).filter(k => !folositeNdt.has(k)).length : 0
  return {
    randuri, anulate, tronsonNr: tn,
    izo: f?.izo?.stare || 'necitit', ndtStare: ndt ? 'ok' : (ndtOk ? 'fara_tronson_nr' : f?.ndt?.stare || 'necitit'),
    ndtNecitite: ndt ? ndt.necitite.length : 0, ndtAltTronson: ndt ? ndt.altTronson.length : 0, ndtIgnorate: ndt ? ndt.ignorate.length : 0, ndtFaraSudura,
    izoNegasite: izoOk ? (Number(f.izo.negasite) || 0) : 0,
  }
}

// Coloanele tabelului de execuție (cheia din rând + eticheta). Rezumatul lipsurilor se face pe EXACT aceste coloane.
// Buletinul VT are macheta lui (secțiunea 8): rândurile din pachete, rezumatul propriu (rezumatVt).
export const COLOANE = {
  tabel_sudura: [
    ['serii', 'Serii țevi'], ['dimensiune', 'Diametru / grosime'], ['data', 'Data execuției'], ['sudori', 'Sudor'], ['poanson', 'Poanson'],
    ['wps', 'Procedura WPS'], ['vt', 'Examinare vizuală (VT)'], ['ndt', 'Rezultat NDT / buletin'],
  ],
}
// sursa fiecărei coloane: dacă sursa n-a fost citită, celulele goale sunt „necitite”, nu „lipsă în ERP”
const SURSA_COLOANA = { serii: 'izo', dimensiune: 'izo', ndt: 'ndt', vt: 'ndt' }

// Rezumatul lipsurilor pe tronson, afișat în ecran înainte de generare: pe fiecare coloană câte celule rămân goale și de ce.
export function rezumatLipsuri(tip, rez, f) {
  const total = rez.randuri.length
  const coloane = COLOANE[tip].map(([k, eticheta]) => {
    const goale = rez.randuri.filter(r => r[k] == null).length
    const s = SURSA_COLOANA[k]
    let motiv = null
    if (s === 'izo' && rez.izo !== 'ok') motiv = necititDin(f?.izo, 'Izometria (serii, dimensiuni)')
    if (s === 'ndt' && rez.ndtStare !== 'ok') {
      motiv = rez.ndtStare === 'fara_tronson_nr'
        ? `Arhiva NDT: numărul tronsonului nu se poate deduce din codul „${txt(f?.tronson?.cod)}” (buletinele nu se pot lega de suduri)`
        : necititDin(f?.ndt, 'Arhiva NDT')
    }
    return { cheie: k, eticheta, goale, total, necitit: !!motiv && goale > 0, motiv }
  })
  const note = []
  if (rez.anulate) note.push(`${rez.anulate} suduri anulate în Izometrie nu intră în document.`)
  if (rez.ndtFaraSudura) note.push(`${rez.ndtFaraSudura} suduri din buletinele NDT ale tronsonului nu există în ERP (nu apar în document).`)
  if (rez.ndtNecitite) note.push(`${rez.ndtNecitite} rânduri din buletinele NDT au codul sudurii necitit.`)
  if (rez.ndtAltTronson) note.push(`${rez.ndtAltTronson} rânduri din buletinele NDT ale tronsonului sunt pe alt tronson.`)
  if (rez.ndtIgnorate) note.push(`${rez.ndtIgnorate} rânduri NDT nu s-au putut evalua.`)
  if (rez.izoNegasite) note.push(`${rez.izoNegasite} țevi / bucăți legate de suduri nu s-au găsit (șterse sau fără drept de citire): seria / dimensiunea lor rămâne goală.`)
  const conflicteVt = rez.randuri.filter(r => r.vtStare === 'conflict').length
  // VT e în ambele documente (coloană în tabel, rubrică în buletin): conflictul se spune la amândouă
  if (conflicteVt) note.push(`${conflicteVt} suduri au rezultate VT contradictorii în arhivă: rubrica rămâne goală, de completat de CTC.`)
  const conflicteNdt = rez.randuri.filter(r => r.ndtConflict).length
  if (tip === 'tabel_sudura' && conflicteNdt) note.push(`${conflicteNdt} suduri au rezultate NDT contradictorii în arhivă: în tabel apar „de verificat în arhiva NDT”.`)
  const faraExecutie = rez.randuri.filter(r => !r.areExecutie).length
  if (tip === 'tabel_sudura' && faraExecutie) note.push(`${faraExecutie} suduri nu au execuția înregistrată în CTC (data, sudorul și procedura vin doar din Izometrie, dacă există).`)
  return { total, coloane, note, gol: total === 0 }
}

// ── 7. antetul documentelor (din cartea CTC + tronsonul ales) ──
export function antetDocument(carte, tronson) {
  const dataContract = carte?.data_contract ? dataRo(String(carte.data_contract).slice(0, 10)) : null
  const contract = areText(carte?.numar_contract) ? txt(carte.numar_contract) + (dataContract ? ` / ${dataContract}` : '') : null
  return {
    beneficiar: areText(carte?.beneficiar_nume) ? txt(carte.beneficiar_nume) : null,
    obiectiv: areText(carte?.denumire_obiectiv) ? txt(carte.denumire_obiectiv) : null,
    contract,
    amplasament: [carte?.localitate, carte?.judet].filter(areText).map(txt).join(', ') || null,
    tronson: txt(tronson?.cod) || null,
  }
}

// Data situației (ziua citirii), în Europe/Bucharest — nu UTC (L17)
export function dataSituatie(ms) {
  const p = new Intl.DateTimeFormat('ro-RO', { timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric' }).formatToParts(new Date(ms))
  const g = (t) => p.find(x => x.type === t)?.value
  return `${g('day')}.${g('month')}.${g('year')}`
}

// ── 8. „Buletin de examinare vizuală a sudurilor” pe macheta responsabilului CTC (29.12.2026) ──
// Rândurile = sudurile tronsonului din PACHETELE DE LANSARE (executie_tevi.sudura_cod), în ordinea de pe traseu (ordoneazaRanduri: pachetul după km, apoi
// poziția în pachet — aceeași ordine ca PV-ul de izolație), cu codul EXACT ca în pachet (doar spațiile de la capete scoase). Nu intră: sudurile anulate în
// Izometrie (cheia are DOAR rânduri „anulata”; una redeclarată după anulare e vie) și cele eliminate prin tăiere (sud_suduri_eliminate active).
// Coloanele 3–5 sunt GOALE; doar bifa omului („Completez la toate sudurile…”) le completează cu „-” / normativul / „ADMIS” — e declarația omului, nu o
// dată din ERP. „ADMIS” NU se scrie pe o sudură al cărei rezultat VT curent în ERP e „respins” (regula modulului: starePeSudura — cea mai recentă
// inspecție, apoi remedierea cea mai mare) sau neclar (rezultate contradictorii, cod nerecunoscut): rândul rămâne gol și apare în avertismente.
// Arhiva VT necitită / parțială = bifa blocată (eșec închis, L18). Lista sudurilor eliminate necitită = generarea oprită (nu „presupun că nu e niciuna”).
export const TEXTE_VT = Object.freeze({
  titlu: (n) => `BULETIN NR.${n} DE EXAMINARE VIZUALĂ A SUDURILOR`,
  fraza: 'Examinarea s-a efectuat pentru îmbinările sudate conform schemei izometrice anexate, rezultatele fiind următoarele:',
  defecte: '-',
  admis: 'ADMIS',
})
const codPachet = (v) => (v === null || v === undefined ? '' : String(v)).trim()
export const esteVtMetoda = (m) => { const x = normalizeazaMetoda(m); return x === 'VT' || x === null }   // metodă lipsă = poate fi VT (conservator)

/**
 * f = { tronson, tevi (ordonate, ctcGenerareIzolatieDb.citesteTeviTronson), suduri (fn_ctc_sudori_propune), ndt: { stare, mesaj, buletine, randuri, eliminate } }
 * → { randuri:[{ teava_id, cod, cheie, vt }], anulate, eliminate, altTronson, nerecunoscute, dubluri, izoFaraPachet, faraCod, tronsonNr, ndtStare, ndtMesaj,
 *     eliminateStare, eliminateInvalide, vtPartial }; vt ∈ 'acceptat' | 'respins' | 'neclar' | 'lipsa' | null (arhiva VT necitită / nelegabilă)
 */
export function construiesteRanduriVt(f) {
  const tn = tronsonNrDinCod(f?.tronson?.cod)
  const izo = (f?.suduri || []).filter(s => s.tronson_id === f?.tronson?.id)
  const cheieIzo = (s) => (tn != null && Number.isInteger(s.nr) ? cheieSudura({ tronson: tn, nr: s.nr, sufix: s.sufix || '' }) : null)
  const vii = new Set(izo.filter(s => s.stare_sudura !== 'anulata').map(cheieIzo).filter(Boolean))
  const anulateChei = new Set(izo.filter(s => s.stare_sudura === 'anulata').map(cheieIzo).filter(k => k && !vii.has(k)))
  const ndtOk = f?.ndt?.stare === 'ok'
  const elimLista = ndtOk && Array.isArray(f.ndt.eliminate) ? f.ndt.eliminate.filter(e => e?.activ === true) : null
  const eliminateChei = new Set((elimLista || []).map(e => cheieDinServer(e.cheie)).filter(Boolean))
  const eliminateInvalide = elimLista ? elimLista.filter(e => !cheieDinServer(e.cheie)).length : 0
  const ndt = ndtOk && tn != null ? ndtPeTronson(f.ndt.buletine, f.ndt.randuri, tn) : null
  // rânduri din buletinele VT confirmate care nu s-au putut lega de o sudură (cod necitit) sau evalua: datele VT sunt parțiale
  const bulVt = new Set((ndtOk ? f.ndt.buletine || [] : []).filter(b => esteVtMetoda(b?.metoda)).map(b => String(b.id)))
  const vtPartial = ndt ? ndt.necitite.filter(r => bulVt.has(String(r?.buletin_id))).length + ndt.ignorate.filter(x => esteVtMetoda(x?.rand?.metoda)).length : 0

  // remedierea din schema izometrică pe cheia sudurii (cea mai mare; sudurile anulate nu contează); null = Izometria necitită
  const remPeId = f?.izo?.stare === 'ok' ? new Map() : null
  for (const d of (remPeId && f.izo.dosar) || []) if (Number.isInteger(d.remediere)) remPeId.set(d.sudura_id, Math.max(d.remediere, remPeId.get(d.sudura_id) || 0))
  const remPeCheie = new Map()
  if (remPeId) for (const s of izo) if (s.stare_sudura !== 'anulata' && cheieIzo(s)) remPeCheie.set(cheieIzo(s), Math.max(remPeId.get(s.sudura_id) || 0, remPeCheie.get(cheieIzo(s)) || 0))
  let remediate = 0

  const randuri = [], anulate = [], eliminate = [], altTronson = [], toateCheile = new Set(), peCheie = new Map()
  let faraCod = 0
  for (const t of f?.tevi || []) {
    if (!t || t.tip_rand === 'separator') continue
    const cod = codPachet(t.sudura_cod)
    if (!cod) { faraCod++; continue }
    const n = tn != null ? normalizeazaRandBuletin(cod, tn) : null
    // sudura de îmbinare: cod citit complet, dar cu numărul ALTUI tronson (ultimul / primul rând din pachet) → intră în buletinul tronsonului ei, nu în două
    if (n && n.motiv === 'alt_tronson') { altTronson.push(cod); continue }
    const cheie = n && n.stare === 'ok' ? n.cheie : null
    if (cheie) toateCheile.add(cheie)
    if (cheie && anulateChei.has(cheie)) { anulate.push(cod); continue }
    if (cheie && eliminateChei.has(cheie)) { eliminate.push(cod); continue }
    let vt = null
    if (ndt) {
      const sv = cheie ? ndt.stare.suduri[cheie]?.metode?.VT : null
      vt = !cheie ? 'neclar' : !sv || sv.stare === 'lipsa' ? 'lipsa' : sv.stare === 'acceptat' ? 'acceptat' : sv.stare === 'respins_fara_refacere' ? 'respins' : 'neclar'
    }
    if (cheie) peCheie.set(cheie, [...(peCheie.get(cheie) || []), cod])
    // „R” / „R2” se adaugă la codul din pachet doar când schema are remediere, iar codul nu o poartă deja
    const rem = cheie && !n.refacuta ? remPeCheie.get(cheie) || 0 : 0
    if (rem) remediate++
    randuri.push({ teava_id: t.id ?? null, cod: rem ? cod + etichetaRemediere(rem) : cod, cheie, vt })
  }
  return {
    randuri, anulate, eliminate, altTronson, faraCod, remediate, remedieriStare: remPeId ? 'ok' : f?.izo?.stare || 'necitit',
    nerecunoscute: tn != null ? randuri.filter(r => !r.cheie).map(r => r.cod) : [],
    dubluri: [...peCheie.values()].filter(l => l.length > 1),
    izoFaraPachet: [...vii].filter(k => !toateCheile.has(k)).map(afisareCodSudura),
    tronsonNr: tn,
    ndtStare: ndt ? 'ok' : ndtOk ? 'fara_tronson_nr' : f?.ndt?.stare || 'necitit',
    ndtMesaj: f?.ndt?.mesaj || null,
    eliminateStare: !elimLista ? 'necitit' : eliminateInvalide ? 'invalid' : 'ok',
    eliminateInvalide, vtPartial,
  }
}

// Motivul pentru care buletinul NU se poate genera (sursele care decid CE suduri intră), null = se poate
export function blocajVt(rez, tronsonCod) {
  if (!rez) return 'Datele tronsonului nu sunt încă citite.'
  if (rez.tronsonNr == null) return `Numărul tronsonului nu se poate deduce din codul „${txt(tronsonCod)}”: sudurile anulate / eliminate nu se pot verifica.`
  if (rez.eliminateStare === 'invalid') return `${rez.eliminateInvalide} intrări din lista sudurilor eliminate au codul nerecunoscut: documentul ar putea conține suduri eliminate.`
  if (rez.eliminateStare !== 'ok') {
    const m = rez.ndtStare === 'fara_drept' ? 'contul nu are drept de citire în arhiva NDT' : `citirea a eșuat${rez.ndtMesaj ? ` (${rez.ndtMesaj})` : ''}`
    return `Lista sudurilor eliminate prin tăiere nu s-a putut citi (${m}): documentul ar putea conține suduri eliminate.`
  }
  if (!rez.randuri.length) return 'Pachetele de lansare ale tronsonului nu au nicio sudură de pus în buletin: documentul ar fi gol.'
  return null
}

// Se poate folosi bifa „Completez la toate sudurile…”? Doar cu arhiva VT citită complet (necitit / parțial = blocat, cu motivul)
export function optiuneAdmisVt(rez) {
  if (!rez) return { permisa: false, motiv: 'Datele tronsonului nu sunt încă citite.' }
  if (rez.ndtStare === 'fara_drept') return { permisa: false, motiv: 'Rezultatele VT din arhiva NDT nu se pot citi (contul nu are drept de citire): nu se poate verifica dacă vreo sudură e respinsă.' }
  if (rez.ndtStare === 'fara_tronson_nr') return { permisa: false, motiv: 'Rezultatele VT nu se pot lega de suduri (numărul tronsonului nu se deduce din cod).' }
  if (rez.ndtStare !== 'ok') return { permisa: false, motiv: `Rezultatele VT din arhiva NDT nu s-au putut citi${rez.ndtMesaj ? ` (${rez.ndtMesaj})` : ''}: nu se poate verifica dacă vreo sudură e respinsă.` }
  if (rez.vtPartial > 0) return { permisa: false, motiv: `${rez.vtPartial} rânduri din buletinele VT confirmate nu s-au putut lega de o sudură (cod necitit / neevaluat): datele VT sunt parțiale.` }
  return { permisa: true, motiv: null }
}

/**
 * Rândurile tipărite: { cod, defecte, normativ, rezultat }. Fără bifă (sau bifă blocată / normativ gol) coloanele 3–5 sunt goale la TOATE sudurile.
 * Cu bifă: „-” / normativul / „ADMIS” doar unde ERP nu are VT „respins” și rezultatul nu e neclar; celelalte rămân goale (listate în respinse / neclare).
 */
export function randuriBuletinVt(rez, { admis = false, normativ = '' } = {}) {
  const opt = optiuneAdmisVt(rez)
  const norm = txt(normativ)
  const aplica = admis === true && opt.permisa && !!norm
  const respinse = [], neclare = []
  let nAdmis = 0
  const randuri = (rez?.randuri || []).map(r => {
    if (r.vt === 'respins') respinse.push(r.cod)
    if (r.vt === 'neclar') neclare.push(r.cod)
    const ok = aplica && (r.vt === 'acceptat' || r.vt === 'lipsa')
    if (ok) nAdmis++
    return { cod: r.cod, defecte: ok ? TEXTE_VT.defecte : '', normativ: ok ? norm : '', rezultat: ok ? TEXTE_VT.admis : '' }
  })
  return { randuri, admis: nAdmis, goale: randuri.length - nAdmis, respinse, neclare, aplica }
}

const lista = (l) => l.join(', ')
// Rezumatul din fereastră: câte suduri, ce nu intră și de ce, ce lipsește, câte vor fi „ADMIS” și câte goale
export function rezumatVt(rez, { admis = false, normativ = '' } = {}) {
  const b = randuriBuletinVt(rez, { admis, normativ })
  const note = [], alerte = []
  if (rez.anulate.length) note.push(`${rez.anulate.length} suduri anulate în Izometrie nu intră: ${lista(rez.anulate)}.`)
  if (rez.eliminate.length) note.push(`${rez.eliminate.length} suduri eliminate prin tăiere nu intră: ${lista(rez.eliminate)}.`)
  if (rez.remediate) note.push(`${rez.remediate} suduri remediate în schema izometrică sunt scrise cu „R” după cod.`)
  if (rez.remedieriStare !== 'ok') alerte.push('Remedierile din Izometrie nu s-au putut citi: sudurile remediate ies fără „R”. Verifică înainte de semnare.')
  if (rez.altTronson.length) note.push(`${rez.altTronson.length} suduri din pachete poartă codul altui tronson (îmbinarea dintre tronsoane) și nu intră aici, ci în buletinul tronsonului lor: ${lista(rez.altTronson)}. Verifică să apară acolo.`)
  if (rez.izoFaraPachet.length) note.push(`${rez.izoFaraPachet.length} suduri declarate în Izometrie nu apar în pachetele de lansare (nu intră în buletin): ${lista(rez.izoFaraPachet)}.`)
  if (rez.nerecunoscute.length) note.push(`${rez.nerecunoscute.length} coduri din pachete nu sunt recunoscute ca suduri ale tronsonului (intră cu codul din pachet, fără verificarea VT): ${lista(rez.nerecunoscute)}.`)
  if (rez.dubluri.length) note.push(`${rez.dubluri.length} suduri apar de mai multe ori în pachete: ${rez.dubluri.map(lista).join('; ')}.`)
  if (rez.faraCod) note.push(`${rez.faraCod} rânduri din pachete nu au cod de sudură (nu intră).`)
  if (b.respinse.length) alerte.push(`${b.respinse.length} suduri au în ERP un buletin VT confirmat cu rezultatul curent „respins”: rubrica rămâne goală — ${lista(b.respinse)}.`)
  if (b.neclare.length) alerte.push(`${b.neclare.length} suduri au rezultatul VT neclar (rezultate contradictorii sau cod nerecunoscut): rubrica rămâne goală — ${lista(b.neclare)}.`)
  const completare = b.aplica
    ? `${b.admis} suduri vor avea „ADMIS”, ${b.goale} rămân cu rubricile goale.`
    : `Rubricile „Defecte”, „Normativ” și „Rezultat” rămân goale la toate cele ${b.randuri.length} suduri (se completează de mână).`
  return { total: b.randuri.length, anulate: rez.anulate.length, eliminate: rez.eliminate.length, admis: b.admis, goale: b.goale, note, alerte, completare }
}

// „Produsul” propus: diametrul × grosimea DOMINANTĂ (cele mai multe rânduri) din pachetele tronsonului + tronsonul; nimic inventat (egalitate / fără date = null)
export function propuneProdusVt(tevi, tronsonCod) {
  const nr = new Map()
  for (const t of tevi || []) {
    if (!t || t.tip_rand === 'separator') continue
    const d = citesteDimensiune(t.dimensiune)
    if (d) { const k = `${d.diametru}|${d.grosime}`; nr.set(k, (nr.get(k) || 0) + 1) }
  }
  const ord = [...nr.entries()].sort((a, b) => b[1] - a[1])
  if (!ord.length) return { text: null, motiv: 'dimensiunile țevilor din pachete lipsesc sau nu se pot citi' }
  const af = (k) => k.replace('|', ' x ')
  if (ord.length > 1 && ord[0][1] === ord[1][1]) return { text: null, motiv: `nu există o dimensiune dominantă (${af(ord[0][0])} și ${af(ord[1][0])} apar de același număr de ori)` }
  const [dia, gr] = ord[0][0].split('|')
  return { text: `Conductă Ø${dia} x ${gr} mm${areText(tronsonCod) ? `, tronson ${txt(tronsonCod)}` : ''}`, motiv: null }
}

// Câmpurile din fereastră ținute minte în browser pe UTILIZATOR + POZIȚIA din carte + tronson (fără schemă nouă). Bifa „ADMIS” NU e aici: nu se ține minte.
export const CAMPURI_VT = Object.freeze(['nr', 'produs', 'pozitie', 'proiectMontaj', 'schemaPag', 'sefSantier', 'examinatorVt', 'normativ'])
export const LUNGIME_CAMP_VT = 200
export const cheieMemorieVt = (userId, docId, tronsonId) => (areText(userId) && docId != null && tronsonId != null ? `ctc_buletin_vt:v1:${txt(userId)}:${docId}:${tronsonId}` : null)
// tolerant: storage lipsă / care aruncă / JSON stricat = nimic ținut minte (formularul pornește gol), niciodată eroare
export function citesteMemorieVt(storage, cheie) {
  if (!storage || !cheie) return {}
  try {
    const o = JSON.parse(storage.getItem(cheie) || 'null')
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {}
    return Object.fromEntries(CAMPURI_VT.filter(k => typeof o[k] === 'string').map(k => [k, o[k].slice(0, LUNGIME_CAMP_VT)]))
  } catch (_) { return {} }
}
export function scrieMemorieVt(storage, cheie, campuri) {
  if (!storage || !cheie) return false
  try {
    storage.setItem(cheie, JSON.stringify(Object.fromEntries(CAMPURI_VT.map(k => [k, typeof campuri?.[k] === 'string' ? campuri[k].slice(0, LUNGIME_CAMP_VT) : '']))))
    return true
  } catch (_) { return false }
}
// Datele documentului din câmpurile ferestrei: text curățat, gol = null (în PDF devine linie de completat)
export function dateDocumentVt(c) {
  const v = (k) => (areText(c?.[k]) ? txt(c[k]) : null)
  return { nr: v('nr'), produs: v('produs'), pozitie: v('pozitie'), proiectMontaj: v('proiectMontaj'), schemaPag: v('schemaPag'), sefSantier: v('sefSantier'), examinatorVt: v('examinatorVt') }
}
export function validareCampuriVt(c, admis) {
  if (!areText(c?.nr)) return 'Scrie numărul buletinului.'
  if (admis === true && !areText(c?.normativ)) return 'Scrie normativul de interpretare (sau scoate bifa de completare).'
  return null
}
