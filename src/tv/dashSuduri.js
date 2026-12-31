// ════════════════════════════════════════════════════════════════
// dashSuduri.js — cardul „Suduri și respingeri” din fila „📈 Dashboard” (Execuție). DOAR citire, DOAR în filă (NU pe televizor).
// Pe lucrare și pe tronson: suduri înregistrate, controlate (implicit PA-UT), respinse la primul control, refăcute și acceptate, nerezolvate (cu codul).
// Pe echipă (poansonul): făcute, controlate, respinse, procent din cele CONTROLATE (doar de la PRAG_CONTROLATE în sus), nerezolvate.
// Starea pe sudură = logica EXISTENTĂ a arhivei NDT (L19): ndtPeTronson (ctcGenerareSudura.js) → starePeSudura (lib/izoNdt.js), doar buletine
// CONFIRMATE, aceeași cheie (tronson|nr|sufix, cheieSudura) și aceeași metodă. Cheia sudurii din Izometrie = numărul tronsonului din cod
// (tronsonNrDinCod) + nr + sufix, exact ca generatorul CTC.
// Echipa: poansoanele din CTC (ctc_sudura_sudori pe execuția inițială, ca în CTC) dacă există, altfel izo_suduri.poanson. Poansonul e pe ECHIPĂ:
// respingerea aparține echipei, nu unui om (ecranul o spune).
// Citirea e COMPLETĂ (keyset până la pagina goală + numărare pe server comparată); orice lipsă = eroare, nu listă tăiată (L23, L18).
// Runda 2: citirile pleacă în paralel (felii de id-uri / bucăți de buletine, cel mult LIMITA_CERERI cereri deodată), cu progres; o cheie controlată se
// numără O dată pe lucrare și ajunge la EXACT un loc pe tronson / echipă („neatribuibile” când nu se poate lega de o singură sudură / tronson).
// Fără nume de oameni, fără prețuri. Date sintetice în teste.
// ════════════════════════════════════════════════════════════════
import { citesteToate } from '../lib/citireCompleta.js'
import { cheieSudura } from '../lib/izoSudura.js'
import { normalizeazaMetoda, afisareCodSudura } from '../lib/izoNdt.js'
import { tronsonNrDinCod, cheieDinServer } from '../izoBuletineNdtLogica.js'
import { ndtPeTronson } from '../ctc/ctcGenerareSudura.js'
import { TIPURI_SUDURA_NUMARATE, STARI_SUDURA_NUMARATE } from './tvProgres.js'

export const METODA_IMPLICITA = 'PA-UT'
export const PRAG_CONTROLATE = 20          // sub atâtea suduri controlate nu se dă procent („prea puține”)
export const ETICHETA_FARA_SUDOR = 'fără sudor trecut'
export const ETICHETA_NEATRIBUIBILE = 'neatribuibile'
export const NOTA_ECHIPA = 'Poansonul e al echipei care a sudat, deci respingerile sunt ale echipei, nu ale unui om anume.'
const BUCATA = 100

const txt = v => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim()
const areText = v => txt(v) !== ''
const bucati = (lista, n = BUCATA) => { const r = []; for (let i = 0; i < lista.length; i += n) r.push(lista.slice(i, i + n)); return r }
const eroare = mesaj => Object.assign(new Error(mesaj), { code: mesaj })

// Echipa dintr-un text de poanson („AA/BB;CC”, „bb / aa”): codurile, fără dubluri, în ordine fixă → aceeași echipă oricum ar fi scrisă.
// Separatorii: „/”, „;”, „,”, „+”. Gol → null (= „fără sudor trecut”).
export function echipaDinPoanson(text) {
  const coduri = String(text ?? '').toUpperCase().split(/[/;,+]+/).map(txt).filter(Boolean)
  if (!coduri.length) return null
  return [...new Set(coduri)].sort((a, b) => a.localeCompare(b, 'ro')).join(' / ')
}

// Codul de afișat al unei chei („12|126|” → „T12S126”)
export const codSudura = cheie => afisareCodSudura(cheie)
const ordineCheie = (a, b) => {
  const [ta, na, sa] = a.split('|'), [tb, nb, sb] = b.split('|')
  return Number(ta) - Number(tb) || Number(na) - Number(nb) || (sa < sb ? -1 : sa > sb ? 1 : 0)
}

// ---- Calculul (pur) ------------------------------------------------------------------------------------------------
// raw = { tronsoane, suduri, ctc: { stare, executii, sudori, poansoane, mesaj? }, ndt: { stare, buletine, randuri, eliminate, mesaj? } }
// ndt.stare / ctc.stare: 'ok' | 'fara_drept' | 'eroare' (necitit ≠ gol, L18)
// Clasificarea unei suduri pe metodă (din starea arhivei):
//   controlată = are cel puțin un rezultat confirmat pe metodă;
//   primul control = grupul CEL MAI VECHI de rezultate (cea mai veche dată de inspecție, la ea remedierea cea mai mică): „respins” / „acceptat”
//     doar dacă tot grupul spune același lucru; rezultate diferite la aceeași inspecție = „neclar” (review r1 P2: nu se alege după id-ul
//     buletinului; decide doar valoarea rândurilor, deci rezultatul nu depinde de ordinea / id-urile rândurilor);
//   refăcută și acceptată = are un „respins” în istoric și starea de acum e „acceptat”;
//   nerezolvată = ultimul rezultat e „respins”, fără „acceptat” ulterior (respins_fara_refacere), și nu e eliminată prin tăiere;
//   de verificat = starea de ACUM nu se poate stabili (conflict în arhivă) — nu se ghicește.
const REZ_CUNOSCUT = new Set(['acceptat', 'respins'])
function rezultatUnic(grup) {
  const rez = new Set(grup.map(r => r._rezultat))
  return rez.size === 1 && REZ_CUNOSCUT.has(grup[0]._rezultat) ? grup[0]._rezultat : 'neclar'
}
export function primulControl(istoric) {
  const ist = Array.isArray(istoric) ? istoric : []
  if (!ist.length) return 'neclar'
  // fără dată de inspecție pe unele rânduri ordinea nu se știe: clar doar dacă toate rândurile spun același lucru
  if (ist.length > 1 && ist.some(r => !r._dataInspectie)) return rezultatUnic(ist)
  let d, rem
  for (const r of ist) if (d === undefined || r._dataInspectie < d || (r._dataInspectie === d && r._remediere < rem)) { d = r._dataInspectie; rem = r._remediere }
  return rezultatUnic(ist.filter(r => r._dataInspectie === d && r._remediere === rem))
}
export function clasificaSudura(stare, cheie, metoda, eliminate = new Set()) {
  const s = stare?.suduri?.[cheie]?.metode?.[metoda]
  if (!s || s.stare === 'lipsa') return { controlata: false }
  const ist = Array.isArray(s.istoric) ? s.istoric : []
  const areRespins = ist.some(r => r._rezultat === 'respins')
  const prim = primulControl(ist)
  const elim = eliminate.has(cheie)
  const conflict = s.stare === 'conflict'
  return {
    controlata: true,
    prim,
    respinsaPrim: prim === 'respins',
    primNeclar: prim === 'neclar',
    deVerificat: conflict,
    refacutaAcceptata: s.stare === 'acceptat' && areRespins,
    nerezolvata: s.stare === 'respins_fara_refacere' && !elim,
    eliminata: s.stare === 'respins_fara_refacere' && elim,
  }
}

// totalurile unei entități (lucrare / tronson / echipă / neatribuibile) — aceleași câmpuri peste tot, ca sumele să se poată verifica
const gol = () => ({ controlate: 0, respinsePrim: 0, refacuteAcceptate: 0, nerezolvate: [], deVerificat: [], primNeclar: [], eliminate: 0, faraInregistrare: 0 })
function aduna(t, k, cheie, inregistrata = true) {
  if (!k?.controlata) return
  t.controlate++
  if (!inregistrata) t.faraInregistrare++
  if (k.respinsaPrim) t.respinsePrim++
  if (k.primNeclar) t.primNeclar.push(cheie)
  if (k.deVerificat) t.deVerificat.push(cheie)
  if (k.refacutaAcceptata) t.refacuteAcceptate++
  if (k.nerezolvata) t.nerezolvate.push(cheie)
  if (k.eliminata) t.eliminate++
}
const coduri = chei => [...chei].sort(ordineCheie).map(codSudura)
const procentDin = (respinse, controlate) => Math.round((respinse / controlate) * 1000) / 10
// procentul de respingere: SIGUR doar fără suduri cu primul control neclar; altfel interval [cel puțin, cel mult] (L18: necunoscut ≠ 0)
function procentEchipa(respinse, neclare, controlate) {
  if (!(controlate >= PRAG_CONTROLATE)) return { procent: null, interval: null }
  if (neclare > 0) return { procent: null, interval: [procentDin(respinse, controlate), procentDin(respinse + neclare, controlate)] }
  return { procent: procentDin(respinse, controlate), interval: null }
}

export function calculeazaSuduri(raw, metodaCeruta = METODA_IMPLICITA) {
  const metoda = normalizeazaMetoda(metodaCeruta) || METODA_IMPLICITA
  const avertismente = []
  const tronsoane = (raw?.tronsoane || []).slice().sort((a, b) => (Number(a.ordine ?? 1e9) - Number(b.ordine ?? 1e9)) || (a.id - b.id))
  const tn = new Map(tronsoane.map(t => [t.id, tronsonNrDinCod(t.cod)]))
  // două tronsoane cu același număr: cheile sudurilor lor se suprapun (buletinele nu le pot despărți) — se spune, nu se ascunde
  const peNr = new Map()
  for (const t of tronsoane) { const n = tn.get(t.id); if (n != null) peNr.set(n, [...(peNr.get(n) || []), t.cod]) }
  for (const [, l] of peNr) if (l.length > 1) avertismente.push(`Tronsoanele ${l.join(', ')} au același număr: buletinele lor nu se pot despărți pe tronson (controlul lor apare la „neatribuibile”).`)
  const faraNr = tronsoane.filter(t => tn.get(t.id) == null).map(t => t.cod)
  if (faraNr.length) avertismente.push(`Tronsoane fără număr în cod (sudurile lor nu se pot lega de buletine): ${faraNr.join(', ')}.`)

  // echipa din CTC: poansoanele active de pe execuția INIȚIALĂ (remediere 0), ca în generatorul CTC
  const echipaCtc = new Map()
  if (raw?.ctc?.stare === 'ok') {
    const cod = new Map((raw.ctc.poansoane || []).map(p => [String(p.id), p.cod]))
    const sudPeEx = new Map((raw.ctc.executii || []).filter(e => e.stare === 'activa' && Number(e.remediere) === 0).map(e => [String(e.id), e.sudura_id]))
    const peSud = new Map()
    for (const s of raw.ctc.sudori || []) {
      if (s.stare !== 'activa') continue
      const sid = sudPeEx.get(String(s.executie_id)), c = cod.get(String(s.poanson_id))
      if (sid == null || !areText(c)) continue
      peSud.set(String(sid), [...(peSud.get(String(sid)) || []), c])
    }
    for (const [sid, l] of peSud) { const e = echipaDinPoanson(l.join('/')); if (e) echipaCtc.set(sid, e) }
  } else if (raw?.ctc) avertismente.push('Poansoanele din CTC nu s-au putut citi: echipa vine doar din Izometrie.')

  // arhiva NDT, pe tot proiectul (tronsonul RÂNDULUI decide, ca în ndtPeTronson)
  const ndtOk = raw?.ndt?.stare === 'ok'
  let stare = null, necitite = 0, metode = []
  let eliminate = new Set()
  if (ndtOk) {
    const r = ndtPeTronson(raw.ndt.buletine, raw.ndt.randuri, null)
    stare = r.stare
    necitite = r.necitite.length + r.ignorate.length
    metode = [...new Set((raw.ndt.buletine || []).map(b => normalizeazaMetoda(b.metoda)).filter(Boolean))].sort()
    eliminate = new Set((raw.ndt.eliminate || []).filter(e => e.activ !== false).map(e => cheieDinServer(e.cheie)).filter(Boolean))
    if (necitite) avertismente.push(`${necitite} rânduri din buletinele confirmate nu au codul sudurii citit (nu intră în calcul).`)
  }

  // sudurile din Izometrie, cu cheia și echipa lor
  const suduri = (raw?.suduri || []).map(s => {
    const n = tn.get(s.tronson_id)
    const cheie = n != null && Number.isInteger(s.nr) ? cheieSudura({ tronson: n, nr: s.nr, sufix: s.sufix || '' }) : null
    const dinCtc = echipaCtc.get(String(s.id))
    const echipa = dinCtc || echipaDinPoanson(s.poanson)
    return { id: s.id, tronson_id: s.tronson_id, cheie, echipa, sursa: dinCtc ? 'ctc' : echipa ? 'izo' : null }
  })
  const faraCheie = suduri.filter(s => !s.cheie).length
  // cheie → sudurile din Izometrie cu ea (mai multe = cheie comună: controlul nu se poate atribui unei suduri anume)
  const sudPeCheie = new Map()
  for (const s of suduri) if (s.cheie) sudPeCheie.set(s.cheie, [...(sudPeCheie.get(s.cheie) || []), s])
  const comune = [...sudPeCheie].filter(([, l]) => l.length > 1).map(([c]) => c)
  if (comune.length) avertismente.push(`${comune.length === 1 ? 'Un cod de sudură apare' : `${comune.length} coduri de sudură apar`} la mai multe suduri înregistrate (${coduri(comune).slice(0, 10).join(', ')}${comune.length > 10 ? '…' : ''}): controlul lor nu se poate atribui unei echipe și apare la „neatribuibile”.`)
  // numărul tronsonului → tronsoanele cu el (mai multe = număr comun: buletinele nu le pot despărți)
  const tronsPeNr = new Map()
  for (const t of tronsoane) { const n = tn.get(t.id); if (n != null) tronsPeNr.set(String(n), [...(tronsPeNr.get(String(n)) || []), t.id]) }

  // Fiecare cheie controlată din arhivă se numără O SINGURĂ DATĂ pe lucrare și ajunge la EXACT UN loc pe tronson și pe echipă (review r1 P1):
  //   tronson: tronsonul unic cu numărul din cheie; număr necunoscut sau comun mai multor tronsoane → „neatribuibile”;
  //   echipă: sudura unică din Izometrie cu cheia → echipa ei (sau „fără sudor trecut”); cheia la 0 suduri (neînregistrată), la mai
  //   multe suduri sau cu număr comun mai multor tronsoane → „neatribuibile”. Deci: Σ tronsoane + neatribuibile = lucrare și Σ echipe + fără sudor + neatribuibile = lucrare.
  const lucrare = { inregistrate: suduri.length, ...gol(), tronsonNecunoscut: 0, faraCheie, necitite }
  const peTronsonId = new Map()
  const neatribTronson = { ...gol(), motive: { tronsonNecunoscut: 0, numarComun: 0 } }
  const peEchipa = new Map()      // echipa → totaluri NDT
  const ndtFaraSudor = gol()
  const neatribEchipa = { ...gol(), motive: { neinregistrate: 0, cheieComuna: 0 } }
  if (ndtOk) {
    for (const cheie of Object.keys(stare.suduri)) {
      const k = clasificaSudura(stare, cheie, metoda, eliminate)
      if (!k.controlata) continue
      const sud = sudPeCheie.get(cheie) || []
      const inreg = sud.length > 0
      aduna(lucrare, k, cheie, inreg)
      // tronson
      const tr = tronsPeNr.get(cheie.split('|')[0]) || []
      if (!tr.length) lucrare.tronsonNecunoscut++
      if (tr.length === 1) {
        if (!peTronsonId.has(tr[0])) peTronsonId.set(tr[0], gol())
        aduna(peTronsonId.get(tr[0]), k, cheie, inreg)
      } else {
        aduna(neatribTronson, k, cheie, inreg)
        neatribTronson.motive[tr.length ? 'numarComun' : 'tronsonNecunoscut']++
      }
      // echipă
      // numărul comun mai multor tronsoane oprește și atribuirea pe echipă: că doar unul are sudura înregistrată nu dovedește că buletinul e al ei (r2 P1)
      if (sud.length === 1 && tr.length <= 1) {
        const e = sud[0].echipa
        let t = ndtFaraSudor
        if (e) { if (!peEchipa.has(e)) peEchipa.set(e, gol()); t = peEchipa.get(e) }
        aduna(t, k, cheie)
      } else {
        aduna(neatribEchipa, k, cheie, inreg)
        neatribEchipa.motive[sud.length ? 'cheieComuna' : 'neinregistrate']++
      }
    }
  }
  const fin = t => ({ ...t, nerezolvate: coduri(t.nerezolvate), deVerificat: coduri(t.deVerificat), primNeclar: coduri(t.primNeclar) })

  const peTronson = tronsoane.map(t => {
    const n = tn.get(t.id)
    const inregistrate = suduri.filter(s => s.tronson_id === t.id).length
    const comun = n != null && (tronsPeNr.get(String(n)) || []).length > 1
    const ndt = !ndtOk || n == null || comun ? null : fin(peTronsonId.get(t.id) || gol())
    return { id: t.id, cod: t.cod, inregistrate, ndt, numarComun: comun }
  })

  // pe echipă: „făcute” = sudurile din Izometrie ale echipei; controlul = cheile atribuite ei mai sus
  const facute = new Map()
  let facuteFaraSudor = 0
  for (const s of suduri) { if (s.echipa) facute.set(s.echipa, (facute.get(s.echipa) || 0) + 1); else facuteFaraSudor++ }
  // un rând al tabelului pe echipă (aceeași formă și în Excel); arhiva necitită = null peste tot (necunoscut, nu zero — L18)
  const randEchipa = (echipa, nFacute, t) => {
    if (!ndtOk) return { echipa, facute: nFacute, controlate: null, respinse: null, refacute: null, nerezolvate: null, primNeclar: null, deVerificat: null, procent: null, interval: null, putine: false, coduriNerezolvate: [], coduriDeVerificat: [] }
    const deVerif = new Set([...t.deVerificat, ...t.primNeclar])
    return {
      echipa, facute: nFacute, controlate: t.controlate, respinse: t.respinsePrim, refacute: t.refacuteAcceptate, nerezolvate: t.nerezolvate.length,
      primNeclar: t.primNeclar.length, deVerificat: deVerif.size, ...procentEchipa(t.respinsePrim, t.primNeclar.length, t.controlate),
      putine: t.controlate < PRAG_CONTROLATE, coduriNerezolvate: coduri(t.nerezolvate), coduriDeVerificat: coduri(deVerif),
    }
  }
  const numeEchipe = new Set([...facute.keys(), ...peEchipa.keys()])
  const listaEchipe = [...numeEchipe].map(e => randEchipa(e, facute.get(e) || 0, peEchipa.get(e) || gol()))
    .sort((a, b) => b.facute - a.facute || a.echipa.localeCompare(b.echipa, 'ro'))
  const cuSudor = suduri.filter(s => s.echipa).length
  const neatribuibile = ndtOk ? { ...randEchipa(ETICHETA_NEATRIBUIBILE, null, neatribEchipa), motive: neatribEchipa.motive } : null

  return {
    metoda, metode, ndtStare: raw?.ndt?.stare || 'eroare', ndtMesaj: raw?.ndt?.mesaj || null,
    lucrare: ndtOk ? fin(lucrare) : { inregistrate: suduri.length, faraCheie },
    tronsoane: peTronson,
    tronsoaneNeatribuibile: ndtOk ? { ...fin(neatribTronson), motive: neatribTronson.motive } : null,
    echipe: listaEchipe,
    faraSudor: randEchipa(ETICHETA_FARA_SUDOR, facuteFaraSudor, ndtFaraSudor),
    neatribuibile,
    acoperire: { cuSudor, total: suduri.length, dinCtc: suduri.filter(s => s.sursa === 'ctc').length, dinIzo: suduri.filter(s => s.sursa === 'izo').length },
    avertismente,
  }
}

// Textul procentului (ecran + Excel): sigur / interval cu explicație / prea puține / necunoscut
export function textProcent(e) {
  if (e.controlate == null) return '—'
  if (e.procent != null) return e.procent
  if (e.interval) return `între ${fmtPr(e.interval[0])}% și ${fmtPr(e.interval[1])}% (${e.primNeclar} cu primul control neclar)`
  return 'prea puține'
}
const fmtPr = v => String(v).replace('.', ',')

// progresul citirii: „suduri 2.000 din 4.442 · rânduri de buletin 1.000” (totalul apare când se știe)
export function textProgres(p) {
  const f = n => Number(n || 0).toLocaleString('ro-RO')
  const parte = (et, x) => `${et} ${f(x?.citite)}${x?.total != null ? ` din ${f(x.total)}` : ''}`
  return `${parte('suduri', p?.suduri)} · ${parte('rânduri de buletin', p?.randuri)}`
}

export function textAcoperire(a) {
  const f = n => n.toLocaleString('ro-RO')
  return `Sudorul e trecut la ${f(a.cuSudor)} din ${f(a.total)} de suduri.`
}

// ---- Citirea din BD (doar select + RPC-urile de drept existente) -----------------------------------------------------
async function numara(promise, ce) {
  const { count, error } = await promise
  if (error) throw error
  if (!Number.isFinite(count)) throw eroare(`număr lipsă (${ce})`)
  return count
}
// dreptul (RPC existent): true / false / null (eroare sau alt răspuns = necunoscut, L18)
async function drept(promise) {
  try { const { data, error } = await promise; return error ? null : data === true ? true : data === false ? false : null } catch { return null }
}
const mesajEroare = e => (e?.code && e.code !== e?.message ? `cod ${e.code}` : e?.message || 'citire nereușită')

// ---- Citire în paralel, cu aceeași garanție de completitudine (observația din proba pe date reale: ~20 s secvențial) ----
// LIMITA_CERERI = plafonul COMUN pe toată citirea cardului (tabele + bucăți + felii la un loc), pus pe client, la fiecare cerere (r2 P2):
// feliile din bucăți se înmulțeau (24 de cereri deodată). Așteptarea e doar în jurul unei cereri, deci nu se poate bloca singură.
export const LIMITA_CERERI = 6
export function cuLimitaCereri(client, n = LIMITA_CERERI) {
  let active = 0
  const coada = []
  const cerere = async (b) => {
    if (active >= n) await new Promise(r => coada.push(r)); else active++
    try { return await b } finally { const u = coada.shift(); if (u) u(); else active-- }   // locul trece direct la următorul
  }
  const inv = b => new Proxy(b, { get(t, k) {
    if (k === 'then') return (ok, er) => cerere(t).then(ok, er)
    const v = t[k]
    return typeof v === 'function' ? (...a) => inv(v.apply(t, a)) : v
  } })
  return { from: t => inv(client.from(t)), rpc: (...a) => inv(client.rpc(...a)) }
}
export const CONCURENTA = 4      // bucăți de `.in()` citite deodată
export const MAX_FELII = 6       // felii de id-uri citite deodată dintr-un tabel (ținta: o singură pagină pe felie)
const FELIE_TINTA = 800
const PAS = 1000                 // = plafonul serverului (max-rows)
// fn pe fiecare element, cel mult `n` deodată; rezultatele în ordinea listei; prima eroare se aruncă
export async function inParalel(lista, fn, n = CONCURENTA) {
  const out = new Array(lista.length)
  let i = 0
  const lucrator = async () => { while (i < lista.length) { const j = i++; out[j] = await fn(lista[j], j) } }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, lista.length)) }, lucrator))
  return out
}
// keyset (id crescător) într-o felie [deLa, panaLa) de id-uri, ÎNTOTDEAUNA până la pagina goală (L23): o pagină scurtă nu dovedește sfârșitul
// (plafon mai mic pe server sau rând apărut după numărare); capete null = fără limită; fiecare pagină raportată.
async function citesteFelie(fabrica, deLa, panaLa, laPagina) {
  const tot = []
  for (let ultim = null; ;) {
    let q = fabrica()
    if (deLa != null) q = q.gte('id', deLa)
    if (panaLa != null) q = q.lt('id', panaLa)
    q = q.order('id', { ascending: true }).limit(PAS)
    if (ultim != null) q = q.gt('id', ultim)
    const { data, error } = await q
    if (error) throw error
    if (!Array.isArray(data)) throw eroare('citire: răspuns neașteptat')
    if (!data.length) return tot
    const u = data[data.length - 1].id
    if (u == null || (ultim != null && !(u > ultim))) throw eroare('paginare: id lipsă sau neordonat')
    for (const r of data) tot.push(r)
    laPagina?.(data.length)
    ultim = u
  }
}
async function capatId(fabrica, crescator) {
  const { data, error } = await fabrica().order('id', { ascending: crescator }).limit(1)
  if (error) throw error
  return Array.isArray(data) && data.length ? data[0].id : null
}
// Toate rândurile: numărare pe server + capetele id-urilor deodată, apoi felii de id-uri citite în paralel (fiecare keyset complet; prima felie
// fără capăt de jos, ultima fără capăt de sus, deci un rând nu poate cădea între felii). Garanția rămâne cea de dinainte: id-uri unice și
// număr citit = număr de pe server, altfel eroare (L23, L18).
export async function citesteToateKeyset(fabrica, fabricaNumar, ce, laPagina, laTotal) {
  const [n, mn, mx] = await Promise.all([numara(fabricaNumar(), ce), capatId(fabrica, true), capatId(fabrica, false)])
  laTotal?.(n)
  const felii = Number.isFinite(mn) && Number.isFinite(mx) ? Math.min(MAX_FELII, Math.ceil(n / FELIE_TINTA)) : 1
  const limite = []
  if (felii <= 1) limite.push([null, null])
  else {
    const lat = Math.ceil((mx - mn + 1) / felii)
    for (let k = 0; k < felii; k++) limite.push([k === 0 ? null : mn + k * lat, k === felii - 1 ? null : mn + (k + 1) * lat])
  }
  const rows = (await Promise.all(limite.map(([a, b]) => citesteFelie(fabrica, a, b, laPagina)))).flat()
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw eroare(`citire incompletă: rânduri dublate (${ce}), reîncearcă`)
  if (rows.length !== n) throw eroare(`citire incompletă: ${rows.length} din ${n} ${ce} (datele s-au schimbat în timpul citirii, reîncearcă)`)
  return rows
}

// opt.onProgres({ suduri: { citite, total }, randuri: { citite, total } }) — total null cât nu se știe încă
export async function citesteSuduri(clientBrut, proiect, opt = {}) {
  const client = cuLimitaCereri(clientBrut)
  const pid = proiect?.id
  if (pid == null) throw eroare('proiect lipsă')
  const pr = { suduri: { citite: 0, total: null }, randuri: { citite: 0, total: null } }
  const anunta = () => { try { opt.onProgres?.({ suduri: { ...pr.suduri }, randuri: { ...pr.randuri } }) } catch { /* progresul nu oprește citirea */ } }
  const [dIzo, dNdt] = await Promise.all([
    drept(client.rpc('fn_izo_citire', { p_proiect: pid })),
    drept(client.rpc('fn_sud_drept', { p_proiect: pid, p_nivel: 'citire' })),
  ])
  if (dIzo === false) throw eroare('neverificat: contul nu are drept de citire pe sudurile proiectului (Izometrie)')
  if (dIzo !== true) throw eroare('neverificat: dreptul de citire pe suduri nu s-a putut verifica')

  const filtruSuduri = q => q.eq('proiect_id', pid).in('tip_sudura', TIPURI_SUDURA_NUMARATE).in('stare', STARI_SUDURA_NUMARATE)
  const tronsoaneP = citesteToate(() => client.from('executie_tronsoane').select('id,cod,ordine').eq('proiect_id', pid))
  const suduriP = citesteToateKeyset(
    () => filtruSuduri(client.from('izo_suduri').select('id,tronson_id,nr,sufix,tip_sudura,stare,poanson')),
    () => filtruSuduri(client.from('izo_suduri').select('id', { count: 'exact', head: true })),
    'suduri', n => { pr.suduri.citite += n; anunta() }, n => { pr.suduri.total = n; anunta() })

  // bucăți de id-uri în `.in()` citite cu concurență limitată; rezultatele unite în ordinea bucăților
  const peBucati = async (ids, citeste) => (await inParalel(bucati(ids), citeste)).flat()

  // poansoanele din CTC (opțional): necitite = se spune, echipa vine din Izometrie
  const ctcP = (async () => {
    try {
      const executii = await citesteToate(() => client.from('ctc_sudura_executii').select('id,sudura_id,remediere,stare').eq('proiect_id', pid).eq('stare', 'activa').eq('remediere', 0))
      const sudori = await peBucati(executii.map(e => e.id), b => citesteToate(() => client.from('ctc_sudura_sudori').select('id,executie_id,poanson_id,stare').in('executie_id', b).eq('stare', 'activa')))
      const idP = [...new Set(sudori.map(s => s.poanson_id).filter(x => x != null))]
      const poansoane = await peBucati(idP, b => citesteToate(() => client.from('ctc_poansoane').select('id,cod').in('id', b)))
      return { stare: 'ok', executii, sudori, poansoane }
    } catch (e) { return { stare: 'eroare', mesaj: mesajEroare(e) } }
  })()

  // arhiva NDT: buletinele CONFIRMATE ale proiectului + rândurile lor (numărate și pe server) + sudurile eliminate prin tăiere active
  const ndtP = (async (tronsoaneProm) => {
    if (dNdt === false) return { stare: 'fara_drept', mesaj: 'contul nu are drept de citire pe arhiva NDT' }
    if (dNdt !== true) return { stare: 'eroare', mesaj: 'dreptul de citire pe arhiva NDT nu s-a putut verifica' }
    try {
      const buletine = await citesteToate(() => client.from('sud_buletine').select('id,proiect_id,tronson_id,metoda,numar,data_buletin,stare').eq('proiect_id', pid).eq('stare', 'confirmat'))
      for (const b of buletine) if (b.stare !== 'confirmat' || String(b.proiect_id) !== String(pid)) throw eroare(`buletinul ${b.id} nu e confirmat pe proiect`)
      // rândurile: pe bucăți de buletine, cel mult CONCURENTA bucăți deodată; fiecare bucată numărată pe server și comparată (ca înainte)
      const bucB = bucati(buletine.map(x => x.id), 200)   // 200 de id-uri într-un `.in()`: mai puține valuri de cereri, URL scurt
      let numarateRamase = bucB.length, totalRanduri = 0
      if (!bucB.length) { pr.randuri.total = 0; anunta() }
      const eliminateP = (async () => peBucati((await tronsoaneProm).map(t => t.id),
        b => citesteToate(() => client.from('sud_suduri_eliminate').select('id,tronson_id,cheie,activ').in('tronson_id', b).eq('activ', true))))()
      eliminateP.catch(() => {})   // eroarea se preia mai jos (await), nu rămâne nepreluată dacă rândurile pică primele
      const randuri = (await inParalel(bucB, b => citesteToateKeyset(
        () => client.from('sud_buletin_randuri').select('id,buletin_id,stare_cod,tronson_nr,nr,sufix,refacuta,remediere,rezultat,data_inspectie').in('buletin_id', b),
        () => client.from('sud_buletin_randuri').select('id', { count: 'exact', head: true }).in('buletin_id', b),
        'rânduri de buletin', n => { pr.randuri.citite += n; anunta() },
        n => { totalRanduri += n; if (--numarateRamase === 0) { pr.randuri.total = totalRanduri; anunta() } }))).flat()
      const eliminate = await eliminateP
      return { stare: 'ok', buletine, randuri, eliminate }
    } catch (e) { return { stare: 'eroare', mesaj: mesajEroare(e) } }
  })(tronsoaneP)

  const [tronsoane, suduri, ctc, ndt] = await Promise.all([tronsoaneP, suduriP, ctcP, ndtP])
  return { tronsoane, suduri, ctc, ndt }
}

// ---- Exportul Excel al tabelului pe echipă (xlsx-js-style, deja în proiect, încărcat la cerere) ------------------------
export const COLOANE_EXCEL = ['Echipa (poansoane)', 'Suduri făcute', 'Controlate', 'Respinse la primul control', '% respingere (din controlate)',
  'Refăcute și acceptate', 'Nerezolvate', 'De verificat', 'Coduri nerezolvate', 'Coduri de verificat']
// rândurile: echipele, „fără sudor trecut”, „neatribuibile” (dacă are controale); procentul nesigur = text cu interval, nu număr (review r1 P2)
export function randuriExcel(rez) {
  const nr = v => (v == null ? '—' : v)
  const rand = e => [e.echipa, nr(e.facute), nr(e.controlate), nr(e.respinse), textProcent(e), nr(e.refacute), nr(e.nerezolvate), nr(e.deVerificat),
    (e.coduriNerezolvate || []).join(', '), (e.coduriDeVerificat || []).join(', ')]
  const na = rez.neatribuibile
  return [...rez.echipe.map(rand), rand(rez.faraSudor), ...(na && na.controlate > 0 ? [rand(na)] : [])]
}
export function numeFisierExcel(codProiect, azi) {
  const slug = txt(codProiect).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'lucrare'
  return `Suduri_pe_echipe_${slug}_${azi}.xlsx`
}
export async function construiesteExcelEchipe(rez, { codProiect = '', azi = '' } = {}) {
  const mod = await import('xlsx-js-style')
  const XLSX = mod.default || mod
  const antet = [
    [`Suduri pe echipă — ${txt(codProiect)} — ${azi}`],
    [`Metoda de control: ${rez.metoda}. ${textAcoperire(rez.acoperire)}`],
    [NOTA_ECHIPA],
    [`Procentul se dă doar de la ${PRAG_CONTROLATE} de suduri controlate. Doar buletine confirmate. Cu suduri „de verificat” (rezultate contradictorii în arhivă) procentul e un interval, nu o cifră sigură.`],
    [`„Neatribuibile” = suduri controlate care nu se pot lega de o singură sudură înregistrată (neînregistrate în Izometrie sau cod comun mai multor suduri).`],
    [],
    COLOANE_EXCEL,
  ]
  const ws = XLSX.utils.aoa_to_sheet([...antet, ...randuriExcel(rez)])
  const cap = { font: { bold: true }, fill: { fgColor: { rgb: 'DDE6F0' } } }
  COLOANE_EXCEL.forEach((_, c) => { const a = XLSX.utils.encode_cell({ r: antet.length - 1, c }); if (ws[a]) ws[a].s = cap })
  if (ws.A1) ws.A1.s = { font: { bold: true, sz: 13 } }
  ws['!cols'] = [{ wch: 28 }, { wch: 13 }, { wch: 12 }, { wch: 16 }, { wch: 26 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 40 }, { wch: 40 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Suduri pe echipe')
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }))
}
