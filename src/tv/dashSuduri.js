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
//   respinsă la primul control = cel mai VECHI rezultat (ordinea arhivei) e „respins”;
//   refăcută și acceptată = are un „respins” în istoric și starea de acum e „acceptat”;
//   nerezolvată = ultimul rezultat e „respins”, fără „acceptat” ulterior (respins_fara_refacere), și nu e eliminată prin tăiere;
//   de verificat = rezultate care nu se pot ordona (conflict în arhivă) — nu se ghicesc.
export function clasificaSudura(stare, cheie, metoda, eliminate = new Set()) {
  const s = stare?.suduri?.[cheie]?.metode?.[metoda]
  if (!s || s.stare === 'lipsa') return { controlata: false }
  const ist = Array.isArray(s.istoric) ? s.istoric : []
  const areRespins = ist.some(r => r._rezultat === 'respins')
  if (s.stare === 'conflict') return { controlata: true, deVerificat: true, areRespins }
  const prim = ist[ist.length - 1]
  const elim = eliminate.has(cheie)
  return {
    controlata: true,
    respinsaPrim: prim?._rezultat === 'respins',
    refacutaAcceptata: s.stare === 'acceptat' && areRespins,
    nerezolvata: s.stare === 'respins_fara_refacere' && !elim,
    eliminata: s.stare === 'respins_fara_refacere' && elim,
  }
}

const gol = () => ({ controlate: 0, respinsePrim: 0, refacuteAcceptate: 0, nerezolvate: [], deVerificat: [], eliminate: 0 })
function aduna(t, k, cheie) {
  if (!k?.controlata) return
  t.controlate++
  if (k.deVerificat) { t.deVerificat.push(cheie); return }
  if (k.respinsaPrim) t.respinsePrim++
  if (k.refacutaAcceptata) t.refacuteAcceptate++
  if (k.nerezolvata) t.nerezolvate.push(cheie)
  if (k.eliminata) t.eliminate++
}
const coduri = chei => [...chei].sort(ordineCheie).map(codSudura)
const procent = (respinse, controlate) => (controlate >= PRAG_CONTROLATE ? Math.round((respinse / controlate) * 1000) / 10 : null)

export function calculeazaSuduri(raw, metodaCeruta = METODA_IMPLICITA) {
  const metoda = normalizeazaMetoda(metodaCeruta) || METODA_IMPLICITA
  const avertismente = []
  const tronsoane = (raw?.tronsoane || []).slice().sort((a, b) => (Number(a.ordine ?? 1e9) - Number(b.ordine ?? 1e9)) || (a.id - b.id))
  const tn = new Map(tronsoane.map(t => [t.id, tronsonNrDinCod(t.cod)]))
  // două tronsoane cu același număr: cheile sudurilor lor se suprapun (buletinele nu le pot despărți) — se spune, nu se ascunde
  const peNr = new Map()
  for (const t of tronsoane) { const n = tn.get(t.id); if (n != null) peNr.set(n, [...(peNr.get(n) || []), t.cod]) }
  for (const [, l] of peNr) if (l.length > 1) avertismente.push(`Tronsoanele ${l.join(', ')} au același număr: buletinele lor nu se pot despărți pe tronson.`)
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
  const cheiInregistrate = new Set(suduri.map(s => s.cheie).filter(Boolean))
  const faraCheie = suduri.filter(s => !s.cheie).length

  // pe lucrare: TOATE cheile din arhivă pe metodă (și cele fără sudură înregistrată în Izometrie)
  const lucrare = { inregistrate: suduri.length, ...gol(), faraInregistrare: 0, tronsonNecunoscut: 0, faraCheie, necitite }
  const peNrTronson = new Map()   // numărul tronsonului → totaluri din arhivă
  if (ndtOk) {
    const nrCunoscute = new Set([...tn.values()].filter(n => n != null).map(String))
    for (const cheie of Object.keys(stare.suduri)) {
      const k = clasificaSudura(stare, cheie, metoda, eliminate)
      if (!k.controlata) continue
      aduna(lucrare, k, cheie)
      if (!cheiInregistrate.has(cheie)) lucrare.faraInregistrare++
      const nrT = cheie.split('|')[0]
      if (!nrCunoscute.has(nrT)) lucrare.tronsonNecunoscut++
      if (!peNrTronson.has(nrT)) peNrTronson.set(nrT, gol())
      aduna(peNrTronson.get(nrT), k, cheie)
    }
  }
  const fin = t => ({ ...t, nerezolvate: coduri(t.nerezolvate), deVerificat: coduri(t.deVerificat) })

  const peTronson = tronsoane.map(t => {
    const n = tn.get(t.id)
    const inregistrate = suduri.filter(s => s.tronson_id === t.id).length
    const ndt = !ndtOk || n == null ? null : fin(peNrTronson.get(String(n)) || gol())
    return { id: t.id, cod: t.cod, inregistrate, ndt }
  })

  // pe echipă: doar sudurile înregistrate (ele au echipă); controlul din arhivă pe aceeași cheie și metodă
  const echipe = new Map()
  const faraSudor = { echipa: ETICHETA_FARA_SUDOR, facute: 0, controlate: ndtOk ? 0 : null, respinse: ndtOk ? 0 : null, nerezolvate: ndtOk ? 0 : null }
  for (const s of suduri) {
    let e = faraSudor
    if (s.echipa) {
      if (!echipe.has(s.echipa)) echipe.set(s.echipa, { echipa: s.echipa, facute: 0, controlate: ndtOk ? 0 : null, respinse: ndtOk ? 0 : null, nerezolvate: ndtOk ? 0 : null, coduriNerezolvate: [] })
      e = echipe.get(s.echipa)
    }
    e.facute++
    if (!ndtOk || !s.cheie) continue
    const k = clasificaSudura(stare, s.cheie, metoda, eliminate)
    if (!k.controlata) continue
    e.controlate++
    if (k.respinsaPrim) e.respinse++
    if (k.nerezolvata) { e.nerezolvate++; if (e.coduriNerezolvate) e.coduriNerezolvate.push(s.cheie) }
  }
  const cuProcent = e => ({ ...e, procent: ndtOk ? procent(e.respinse, e.controlate) : null, putine: ndtOk && e.controlate < PRAG_CONTROLATE,
    ...(e.coduriNerezolvate ? { coduriNerezolvate: coduri(new Set(e.coduriNerezolvate)) } : {}) })
  const listaEchipe = [...echipe.values()].map(cuProcent).sort((a, b) => b.facute - a.facute || a.echipa.localeCompare(b.echipa, 'ro'))
  const cuSudor = suduri.filter(s => s.echipa).length

  return {
    metoda, metode, ndtStare: raw?.ndt?.stare || 'eroare', ndtMesaj: raw?.ndt?.mesaj || null,
    lucrare: ndtOk ? fin(lucrare) : { inregistrate: suduri.length, faraCheie },
    tronsoane: peTronson,
    echipe: listaEchipe,
    faraSudor: cuProcent(faraSudor),
    acoperire: { cuSudor, total: suduri.length, dinCtc: suduri.filter(s => s.sursa === 'ctc').length, dinIzo: suduri.filter(s => s.sursa === 'izo').length },
    avertismente,
  }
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

export async function citesteSuduri(client, proiect) {
  const pid = proiect?.id
  if (pid == null) throw eroare('proiect lipsă')
  const [dIzo, dNdt] = await Promise.all([
    drept(client.rpc('fn_izo_citire', { p_proiect: pid })),
    drept(client.rpc('fn_sud_drept', { p_proiect: pid, p_nivel: 'citire' })),
  ])
  if (dIzo === false) throw eroare('neverificat: contul nu are drept de citire pe sudurile proiectului (Izometrie)')
  if (dIzo !== true) throw eroare('neverificat: dreptul de citire pe suduri nu s-a putut verifica')

  const filtruSuduri = q => q.eq('proiect_id', pid).in('tip_sudura', TIPURI_SUDURA_NUMARATE).in('stare', STARI_SUDURA_NUMARATE)
  const tronsoaneP = citesteToate(() => client.from('executie_tronsoane').select('id,cod,ordine').eq('proiect_id', pid))
  const suduriP = (async () => {
    const [rows, n] = await Promise.all([
      citesteToate(() => filtruSuduri(client.from('izo_suduri').select('id,tronson_id,nr,sufix,tip_sudura,stare,poanson'))),
      numara(filtruSuduri(client.from('izo_suduri').select('id', { count: 'exact', head: true })), 'suduri'),
    ])
    if (rows.length !== n) throw eroare(`citire incompletă: ${rows.length} din ${n} suduri (datele s-au schimbat în timpul citirii, reîncearcă)`)
    return rows
  })()

  // poansoanele din CTC (opțional): necitite = se spune, echipa vine din Izometrie
  const ctcP = (async () => {
    try {
      const executii = await citesteToate(() => client.from('ctc_sudura_executii').select('id,sudura_id,remediere,stare').eq('proiect_id', pid).eq('stare', 'activa').eq('remediere', 0))
      const sudori = []
      for (const b of bucati(executii.map(e => e.id))) for (const x of await citesteToate(() => client.from('ctc_sudura_sudori').select('id,executie_id,poanson_id,stare').in('executie_id', b).eq('stare', 'activa'))) sudori.push(x)
      const idP = [...new Set(sudori.map(s => s.poanson_id).filter(x => x != null))]
      const poansoane = []
      for (const b of bucati(idP)) for (const x of await citesteToate(() => client.from('ctc_poansoane').select('id,cod').in('id', b))) poansoane.push(x)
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
      const randuri = []
      for (const b of bucati(buletine.map(x => x.id))) {
        const [r, n] = await Promise.all([
          citesteToate(() => client.from('sud_buletin_randuri').select('id,buletin_id,stare_cod,tronson_nr,nr,sufix,refacuta,remediere,rezultat,data_inspectie').in('buletin_id', b)),
          numara(client.from('sud_buletin_randuri').select('id', { count: 'exact', head: true }).in('buletin_id', b), 'rânduri de buletin'),
        ])
        if (r.length !== n) throw eroare(`citire incompletă: ${r.length} din ${n} rânduri de buletin (reîncearcă)`)
        for (const x of r) randuri.push(x)
      }
      const tIds = (await tronsoaneProm).map(t => t.id)
      const eliminate = []
      for (const b of bucati(tIds)) for (const x of await citesteToate(() => client.from('sud_suduri_eliminate').select('id,tronson_id,cheie,activ').in('tronson_id', b).eq('activ', true))) eliminate.push(x)
      return { stare: 'ok', buletine, randuri, eliminate }
    } catch (e) { return { stare: 'eroare', mesaj: mesajEroare(e) } }
  })(tronsoaneP)

  const [tronsoane, suduri, ctc, ndt] = await Promise.all([tronsoaneP, suduriP, ctcP, ndtP])
  return { tronsoane, suduri, ctc, ndt }
}

// ---- Exportul Excel al tabelului pe echipă (xlsx-js-style, deja în proiect, încărcat la cerere) ------------------------
export const COLOANE_EXCEL = ['Echipa (poansoane)', 'Suduri făcute', 'Controlate', 'Respinse la primul control', '% respingere (din controlate)', 'Nerezolvate', 'Coduri nerezolvate']
export function randuriExcel(rez) {
  const nr = v => (v == null ? '—' : v)
  const pr = e => (e.procent != null ? e.procent : e.controlate == null ? '—' : 'prea puține')
  const rand = e => [e.echipa, e.facute, nr(e.controlate), nr(e.respinse), pr(e), nr(e.nerezolvate), (e.coduriNerezolvate || []).join(', ')]
  return [...rez.echipe.map(rand), rand(rez.faraSudor)]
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
    [`Procentul se dă doar de la ${PRAG_CONTROLATE} de suduri controlate. Doar buletine confirmate.`],
    [],
    COLOANE_EXCEL,
  ]
  const ws = XLSX.utils.aoa_to_sheet([...antet, ...randuriExcel(rez)])
  const cap = { font: { bold: true }, fill: { fgColor: { rgb: 'DDE6F0' } } }
  COLOANE_EXCEL.forEach((_, c) => { const a = XLSX.utils.encode_cell({ r: antet.length - 1, c }); if (ws[a]) ws[a].s = cap })
  if (ws.A1) ws.A1.s = { font: { bold: true, sz: 13 } }
  ws['!cols'] = [{ wch: 28 }, { wch: 13 }, { wch: 12 }, { wch: 16 }, { wch: 18 }, { wch: 12 }, { wch: 40 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, 'Suduri pe echipe')
  return new Uint8Array(XLSX.write(wb, { bookType: 'xlsx', type: 'array' }))
}
