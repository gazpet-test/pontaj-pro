// mentenantaTrepte.js — logica pură a mentenanței pe TREPTE de service (migrarea 20270302a; docs/logistica/MENTENANTA_TREPTE.md).
// Fără React și fără Supabase (clientul / stocarea se dau ca parametri), ca să fie testabilă. BD-ul decide (view-ul v_ment_trepte_stare,
// RPC-urile fn_ment_propunere / fn_ment_asignare_salveaza / fn_ment_service_finalizeaza): treapta, operațiile așteptate și restanțele se calculează
// DOAR în SQL (o singură definiție, L19). Aici: textele, construcția parametrilor, clasificarea răspunsului (L05), registrul local al cererilor cu
// rezultat necunoscut și gruparea listei pentru ecran.

export const PRAG_ORE = 50                // = fn_ment_prag_ore() (aproape / toleranța treptei)
export const ORE_MAX = 99999              // = refuzul ORE_INVALIDE și CHECK-urile fișei (< 100000)
export const DATA_MIN = '2020-01-01'      // = refuzul DATA_INVALIDA și CHECK ck_lmsv_data
export const OBS_MAX = 500
export const CANTITATE_MAX = 60
export const SURSA_MIN = 3
export const SURSA_MAX = 200
// „migrarea nu e aplicată” = DOAR obiect inexistent (r1 P2: un 42501 pe tabelul nou e o eroare de acces, nu migrare lipsă)
const CODURI_OBIECT_LIPSA = new Set(['42P01', '42883', 'PGRST202', 'PGRST205'])
export const migrareLipsa = err => !!err && (CODURI_OBIECT_LIPSA.has(String(err.code || '')) || /Could not find the (table|function)/i.test(String(err.message || '')))

/**
 * Citire COMPLETĂ cu keyset (L23): pagina(dupa) întoarce { data, error } cu rândurile ordonate după `cheie` și strict după `dupa`;
 * se citește până la pagina goală (nu „mai puțin decât pagina”). Eroarea oricărei pagini = eroare (nu listă parțială). maxPagini = plasă.
 */
export async function citesteToate(pagina, { cheie = 'id', maxPagini = 200 } = {}) {
  const rows = []
  let dupa = null
  for (let i = 0; i < maxPagini; i++) {
    const { data, error } = await pagina(dupa)
    if (error) return { rows: null, error }
    if (!Array.isArray(data)) return { rows: null, error: { message: 'răspuns fără listă' } }
    if (data.length === 0) return { rows, error: null }
    const ultim = data[data.length - 1]?.[cheie]
    if (ultim == null || (dupa != null && !(ultim > dupa))) return { rows: null, error: { message: 'paginare fără progres' } }
    rows.push(...data)
    dupa = ultim
  }
  return { rows: null, error: { message: `lista depășește ${maxPagini} pagini` } }
}

// textele refuzurilor certe (codul = mesajul erorii din RPC); indiciul serverului (hint) are prioritate
export const MESAJ_COD = {
  UTILAJ_LIPSA: 'Alege utilajul.',
  UTILAJ_INEXISTENT: 'Utilajul nu mai există.',
  ORE_INVALIDE: `Orele de la contor: între 0 și ${ORE_MAX.toLocaleString('ro-RO')}.`,
  FARA_PLAN: 'Utilajul nu are șablon de trepte.',
  BAZA_INVALIDA: 'Baza: o treaptă între 0 și 99.999 h.',
  BAZA_SURSA_INVALIDA: `Scrie de unde știi ultima treaptă făcută (${SURSA_MIN}–${SURSA_MAX} caractere).`,
  BAZA_NU_E_TREAPTA: 'Baza trebuie să fie o treaptă (multiplu al pasului șablonului).',
  RODAJ_INVALID: 'Rodajul: orele de la care curge, între 0 și 99.999.',
  VERSIUNE_INVALIDA: 'Reîncarcă pagina.',
  VERSIUNE_SCHIMBATA: 'Planul utilajului s-a schimbat între timp: reîncarcă.',
  SABLON_INEXISTENT: 'Șablonul nu există.',
  SABLON_RETRAS: 'Șablonul e retras: alege versiunea în vigoare.',
  CHEIE_LIPSA: 'Cererea nu are cheie: închide fereastra și deschide-o din nou.',
  CHEIE_ALTA: 'Cheia acestei cereri a fost folosită deja pentru alt service: reîncarcă.',
  TREAPTA_INVALIDA: 'Treapta nu e validă: reîncarcă.',
  TREAPTA_SCHIMBATA: 'Treapta pentru aceste ore e alta: reîncarcă propunerea.',
  TREAPTA_GOALA: 'Șablonul nu are operații pentru această treaptă: verifică șablonul.',
  DATA_INVALIDA: 'Data service-ului: între 01.01.2020 și azi.',
  OBSERVATII_INVALIDE: `Observațiile: cel mult ${OBS_MAX} de caractere.`,
  LINII_INVALIDE: 'Bifează cel puțin o operație făcută.',
  CANTITATE_INVALIDA: `Cantitatea: cel mult ${CANTITATE_MAX} de caractere.`,
  FARA_BAZA: 'Utilajul nu are bază (ultima treaptă făcută): stabilește-o întâi la plan.',
  ORE_REGRES: 'Orele sunt mai mici decât la service-ul anterior: verifică contorul.',
  ORE_SUB_BAZA: 'Orele sunt mult sub ultima treaptă făcută: contor înlocuit? Corectează baza la plan.',
  OPERATIE_NEASTEPTATA: 'O operație bifată nu e cerută acum de plan: reîncarcă propunerea.',
  DOVADA_TREPTE: 'Fișa / intrarea e dovada unui service pe trepte: utilajul, starea, data, denumirea și orele nu se mai schimbă.',
}

export const NIVEL = {
  depasit: { eticheta: 'Depășit', culoare: 'red', ordine: 0 },
  aproape: { eticheta: 'Aproape', culoare: 'orange', ordine: 1 },
  fara_ore: { eticheta: 'Ore necunoscute', culoare: 'yellow', ordine: 2 },
  ok: { eticheta: 'La zi', culoare: 'green', ordine: 3 },
  fara_baza: { eticheta: 'Fără bază', culoare: 'muted', ordine: 4 },
}
export const MOTIV = { treapta: 'treapta', restanta: 'restanță', rodaj: 'rodaj (o singură dată)' }

const text = v => (v == null ? '' : String(v)).trim()
// aceeași curățare ca în RPC: spațiu, tab, CR, LF la capete; gol = lipsă
export const curata = v => { const s = (v == null ? '' : String(v)).replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ''); return s === '' ? null : s }

/** Un întreg nenegativ dintr-un câmp de formular (cifre, fără zecimale / separatoare); altfel null (L17: fără reparsări ambigue). */
export function intreg(v) {
  const s = text(v)
  if (!/^[0-9]{1,6}$/.test(s)) return null
  const n = Number(s)
  return Number.isSafeInteger(n) ? n : null
}

/** Eticheta unei trepte pentru ecran: „Service 1000 h” (+ „la 3000 h” când treapta e alta decât nivelul). */
export function textTreapta(eticheta, treapta) {
  if (eticheta == null && treapta == null) return 'Service: restanțe'
  if (eticheta == null || eticheta === treapta) return `Service ${treapta ?? eticheta} h`
  return `Service ${eticheta} h (la ${treapta} h)`
}

/** Starea utilajelor (rândurile v_ment_trepte_stare), grupată pentru ecran: de făcut (depășit / aproape), ore necunoscute, la zi, fără bază. */
export function grupeazaStare(randuri) {
  const g = { deFacut: [], faraOre: [], ok: [], faraBaza: [], necunoscut: [] }
  for (const r of randuri || []) {
    if (r?.nivel === 'depasit' || r?.nivel === 'aproape') g.deFacut.push(r)
    else if (r?.nivel === 'fara_ore') g.faraOre.push(r)
    else if (r?.nivel === 'ok') g.ok.push(r)
    else if (r?.nivel === 'fara_baza') g.faraBaza.push(r)
    else g.necunoscut.push(r)   // nivel nou / lipsă: arătat separat, nu ascuns și nu „la zi” (L18)
  }
  const dupa = (a, b) => (NIVEL[a.nivel]?.ordine ?? 9) - (NIVEL[b.nivel]?.ordine ?? 9)
    || (a.ore_ramase ?? Infinity) - (b.ore_ramase ?? Infinity) || Number(a.activ_id) - Number(b.activ_id)
  for (const k of Object.keys(g)) g[k].sort(dupa)
  return g
}

/** Bifele inițiale ale fișei: TOATE operațiile propuse sunt bifate (omul debifează ce n-a făcut). Cantitatea = cea orientativă. */
export function bifeInitiale(propunere) {
  const out = {}
  for (const l of propunere?.linii || []) out[String(l.preset_id)] = { bifat: true, cantitate: l.cantitate ?? '' }
  return out
}

/**
 * Bifele după o propunere NOUĂ (ore corectate, „doar restanțe” comutat): alegerile omului pe operațiile care rămân în listă se păstrează
 * (r1 P1: o operație debifată nu redevine „făcută” la recalcul); operațiile noi pornesc bifate; cele care au ieșit din propunere dispar.
 */
export function bifeDupaPropunere(prev, propunere) {
  const init = bifeInitiale(propunere)
  const out = {}
  for (const k of Object.keys(init)) out[k] = prev && Object.hasOwn(prev, k) ? prev[k] : init[k]
  return out
}

/** Validarea fișei înainte de trimitere (serverul reverifică tot sub lock). */
export function valideazaService(f, propunere, azi) {
  const erori = []
  const ore = intreg(f.ore)
  if (ore === null || ore > ORE_MAX) erori.push(MESAJ_COD.ORE_INVALIDE)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.data || '') || f.data < DATA_MIN || !(typeof azi === 'string' && f.data <= azi)) erori.push(MESAJ_COD.DATA_INVALIDA)
  const obs = curata(f.observatii)
  if (obs !== null && obs.length > OBS_MAX) erori.push(MESAJ_COD.OBSERVATII_INVALIDE)
  const linii = liniiBifate(f.bife, propunere)
  if (linii.length === 0) erori.push(MESAJ_COD.LINII_INVALIDE)
  if (linii.some(l => l.cantitate !== null && l.cantitate.length > CANTITATE_MAX)) erori.push(MESAJ_COD.CANTITATE_INVALIDA)
  const nebifate = (propunere?.linii || []).filter(l => !f.bife?.[String(l.preset_id)]?.bifat)
  return { ok: erori.length === 0, erori, nebifate, restanteNoi: nebifate.filter(l => l.motiv === 'treapta') }
}

/** Operațiile bifate, DOAR dintre cele propuse, în ordinea propunerii: [{ preset_id, cantitate }]. */
export function liniiBifate(bife, propunere) {
  const out = []
  for (const l of propunere?.linii || []) {
    const b = bife?.[String(l.preset_id)]
    if (b?.bifat) out.push({ preset_id: Number(l.preset_id), cantitate: curata(b.cantitate) })
  }
  return out
}

/** Parametrii RPC-ului de finalizare — O SINGURĂ construcție, folosită la trimitere și la potrivirea cu rândul de pe server (L19). */
export function payloadService(cheie, activId, propunere, f) {
  return {
    p_cheie: cheie,
    p_activ: Number(activId),
    p_asignare_versiune: propunere?.asignare_versiune ?? null,
    p_treapta_ore: f.doarRestante ? null : (propunere?.treapta_ore ?? null),
    p_ore_contor: intreg(f.ore),
    p_data: f.data,
    p_linii: liniiBifate(f.bife, propunere),
    p_observatii: curata(f.observatii),
  }
}

/** Parametrii RPC-ului de asignare (șablon + bază + rodaj), cu CAS pe versiunea citită. */
export function payloadAsignare(activId, f, versiune) {
  const baza = f.faraBaza ? null : intreg(f.baza)
  return {
    p_activ: Number(activId),
    p_sablon: f.sablon === '' || f.sablon == null ? null : Number(f.sablon),
    p_baza: baza,
    p_baza_sursa: baza === null ? null : curata(f.bazaSursa),
    p_rodaj_de_la_ore: f.rodaj ? intreg(f.rodajDeLa) : null,
    p_versiune: versiune ?? null,
  }
}

/** Bifele unei cereri în forma salvată de RPC (logistica_ment_servicii.linii): { "<preset_id>": cantitate | null }. */
export function liniiCanonice(pLinii) {
  const out = {}
  for (const l of pLinii || []) out[String(l.preset_id)] = l.cantitate ?? null
  return out
}
const acelasiObiect = (a, b) => {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) return false
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort()
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && (a[k] ?? null) === (b[k] ?? null))
}
// SELECT-ul folosit la lămurire: TOATE câmpurile intenției (aceleași care intră în amprenta RPC-ului)
export const COLOANE_LAMURIRE = 'id, cheie, activ_id, versiune_asignare, treapta_ore, ore_contor, data_service, observatii, linii, creat_de, fisa_id'
/** Rândul din logistica_ment_servicii (citit pe cheie) e EXACT cererea trimisă de acest cont? (intenția completă, r2: inclusiv bifele + cantitățile și versiunea) */
export function potrivesteServiciu(rand, payload, uid) {
  if (!rand || !payload || !uid) return false
  return rand.cheie === payload.p_cheie && Number(rand.activ_id) === payload.p_activ && Number(rand.versiune_asignare) === payload.p_asignare_versiune
    && (rand.treapta_ore ?? null) === payload.p_treapta_ore && Number(rand.ore_contor) === payload.p_ore_contor && rand.data_service === payload.p_data
    && (rand.observatii ?? null) === payload.p_observatii && acelasiObiect(rand.linii, liniiCanonice(payload.p_linii)) && rand.creat_de === uid
}

/**
 * Lămurirea unei cereri pe cheie (r1 P1, L05 / L18): citirea pe server are TREI rezultate, nu două.
 *   'gasit'      — rândul cererii există (cererea a trecut): iese din registru;
 *   'absent'     — citirea a reușit și nu există niciun rând pe cheie: cererea NU s-a scris;
 *   'necunoscut' — citirea a eșuat / răspuns fără formă: cheia RĂMÂNE în registru;
 *   'conflict'   — pe cheie există un service cu ALTĂ intenție (r2): nu e succesul acestei cereri; rămâne în registru până decide omul.
 */
export function rezultatLamurire(res, payload, uid) {
  if (!uid || !res || res.error || !Array.isArray(res.data)) return 'necunoscut'
  if (res.data.length === 0) return 'absent'
  return res.data.some(r => potrivesteServiciu(r, payload, uid)) ? 'gasit' : 'conflict'
}

/**
 * Clasificarea răspunsului unui RPC (L05). res = { data, error, status } (forma supabase-js).
 *   ok — 2xx + forma contractului; refuz — 4xx cert (fără 408): nimic scris de ACEST apel; drept — 401 / 403 / 42501;
 *   necunoscut — rețea, 5xx, 408, formă neașteptată: nu se știe dacă s-a scris → aceeași cheie, reconciliere pe server.
 */
export const serviciuValid = d => !!d && typeof d === 'object' && d.ok === true && typeof d.deja === 'boolean'
  && Number.isSafeInteger(d.serviciu_id) && d.serviciu_id > 0 && Number.isSafeInteger(d.fisa_id) && d.fisa_id > 0
export const asignareValida = d => !!d && typeof d === 'object' && d.ok === true && Number.isSafeInteger(d.asignare_id) && d.asignare_id > 0
export function clasificaRaspuns(res, valid) {
  const status = res?.status
  const err = res?.error
  if (!err) {
    if (Number.isInteger(status) && status >= 200 && status < 300 && valid(res?.data)) return { tip: 'ok', rezultat: res.data }
    return { tip: 'necunoscut', motiv: Number.isInteger(status) && (status < 200 || status >= 300) ? `HTTP ${status}` : 'răspuns incomplet' }
  }
  const e4xx = Number.isInteger(status) && status >= 400 && status < 500 && status !== 408
  if (!e4xx) return { tip: 'necunoscut', motiv: err.message || `HTTP ${status}` }
  if (err.code === '42501' || status === 401 || status === 403) return { tip: 'drept', mesaj: 'Nu ai drept de scriere pentru service-ul pe trepte.' }
  const cod = /^PT\d{3}$/.test(err.code || '') ? String(err.message || '') : String(err.code || err.message || '')
  return { tip: 'refuz', cod, mesaj: text(err.hint) || MESAJ_COD[cod] || text(err.message) || 'Refuzat.' }
}

// ── registrul local al cererilor de service cu rezultat NECUNOSCUT (L05: supraviețuiește reîncărcării; o intrare pe cheie) ──
export const PREFIX_REGISTRU = 'gazpet.mentTrepte.inZbor.'
/** Scrie intrarea ÎNAINTE de RPC și o recitește; orice eșec = excepție (cererea NU se trimite). */
export function scrieInZbor(storage, payload, uid) {
  if (!uid) throw new Error('identitatea contului nu e confirmată')   // r2 P1: o intrare fără cont nu mai poate fi regăsită
  if (!storage || !payload?.p_cheie) throw new Error('stocarea locală nu e disponibilă')
  const k = PREFIX_REGISTRU + payload.p_cheie
  const v = JSON.stringify({ v: 1, uid: uid || null, payload, la: new Date().toISOString() })
  storage.setItem(k, v)
  if (storage.getItem(k) !== v) throw new Error('stocarea locală nu a păstrat cererea')
}
export function intrare(storage, cheie) {
  try {
    const o = JSON.parse(storage?.getItem(PREFIX_REGISTRU + cheie) ?? 'null')
    return o?.v === 1 && o.payload?.p_cheie === cheie ? o : null
  } catch { return null }
}
export function stergeInZbor(storage, cheie) { try { storage?.removeItem(PREFIX_REGISTRU + cheie) } catch { /* rămâne: se reconciliază la deschiderea următoare */ } }
/** Intrările contului curent pentru un utilaj (cele ale altui cont rămân neatinse); intrările stricate se ignoră. */
export function citesteInZbor(storage, uid, activId) {
  const out = []
  if (!storage || !uid) return out
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i)
    if (!k || !k.startsWith(PREFIX_REGISTRU)) continue
    const o = intrare(storage, k.slice(PREFIX_REGISTRU.length))
    if (o && o.uid === uid && (activId == null || o.payload.p_activ === Number(activId))) out.push(o)
  }
  return out.sort((a, b) => String(a.la).localeCompare(String(b.la)))
}
