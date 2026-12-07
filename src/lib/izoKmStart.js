// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — km de start al pachetului de lansare (TKT-2026-0401)
// ════════════════════════════════════════════════════════════════════════
// Pachetele de lansare din ERP sunt PROVIZORII (regula owner-ului, 07.12.2026): pe un tronson sunt mai multe, fiecare pornește
// unde s-a terminat precedentul; km-ii corecți vin la final din ridicarea topo. Înainte, fiecare pachet nou primea km-ul de
// început al TRONSONULUI (toate pachetele se suprapuneau) și km-ul nu se putea schimba din ecran.
//
// Aici: logica pură (fără React) pentru
//   * propunerea de km start = sfârșitul pachetului precedent de pe tronson (doar propunere: omul o poate suprascrie, ex. după o
//     subtraversare / un foraj; nimic nu o aplică singur peste o valoare scrisă de om);
//   * citirea și validarea km-ului scris de om (helper-ul existent parseKm din ctcSchelet: „12+500” sau „12500”, L17);
//   * salvarea cu CAS pe rândul pachetului (L01). Recalculul pozițiilor (executie_tevi.poz_km_m) îl face serverul, ATOMIC, în
//     aceeași instrucțiune: trigger-ul trg_executie_pachete_recalc_poz_km (AFTER UPDATE, WHEN km_start_m se schimbă) →
//     fn_executie_recalc_poz_km. Drepturile le verifică tot serverul (RLS fn_executie_pachete_acces + trg_executie_acces_garda);
//     pe tronsoanele în fluxul de montaj E4a, garda a0_izo_flux_pachete refuză schimbarea (42501).
//
// „Sfârșitul unui pachet” = km_start_m + total_lungime_m: aceeași definiție ca verificarea golului de km la exportul IZO
// (verificaExport, src/lib/izoNdt.js, „gol_km”), ca cele două să nu se contrazică (L19).
import { parseKm, kmText } from '../ctc/ctcSchelet.js'
import { paginareKeyset } from '../hrDeciziiUtil.js'

export { kmText }

// numeric din PostgREST: număr sau text zecimal simplu; altceva = necunoscut (L18: nu 0)
const numar = v => (typeof v === 'number' ? (Number.isFinite(v) ? v : null)
  : typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null)
const intreg = v => { const n = numar(v); return n !== null && Number.isInteger(n) && n >= 0 ? n : null }
const cmpId = (a, b) => (numar(a) ?? -Infinity) - (numar(b) ?? -Infinity)

/** Coloanele citite pentru propunere (aceleași în ecran și în teste). */
export const COLOANE_PACHETE_KM = 'id, tronson_id, numar_document, cod_document_full, parent_pachet_id, km_start_m, total_lungime_m, status, tip_pachet'

/** Toate pachetele tronsonului (keyset pe id până la pagina goală, L23). Eroare = aruncă (ecranul o arată, nu „niciun pachet”, L18). */
export async function citestePacheteTronson(client, tronsonId) {
  return paginareKeyset((ultim, pas) => {
    let q = client.from('executie_pachete_lansare').select(COLOANE_PACHETE_KM).eq('tronson_id', tronsonId)
    if (ultim != null) q = q.gt('id', ultim)
    return q.order('id').limit(pas)
  })
}

/**
 * Pachetele care pot fi „precedentul” unui pachet provizoriu.
 *   - același tronson, alt pachet;
 *   - fără pachetul FINAL al tronsonului (tip_pachet 'final_tronson') și fără cele respinse (pachetul care le înlocuiește acoperă aceeași porțiune);
 *   - fără pachetul părinte al unei revizii (revizia acoperă aceeași porțiune ca originalul);
 *   - la un pachet EXISTENT: doar cele create înaintea lui (număr de document mai mic). Așa, refăcând km-ii în ordinea pachetelor,
 *     fiecare propunere se sprijină pe cele deja corectate.
 */
function candidati(pachete, tronsonId, pachet) {
  const nrPropriu = pachet ? intreg(pachet.numar_document) : null
  return (pachete || []).filter(p => p && p.id != null
    && String(p.tronson_id) === String(tronsonId)
    && (!pachet || String(p.id) !== String(pachet.id))
    && p.tip_pachet !== 'final_tronson'
    && p.status !== 'respins'
    && !(pachet && pachet.parent_pachet_id != null && String(p.id) === String(pachet.parent_pachet_id))
    && (!pachet || (nrPropriu !== null && intreg(p.numar_document) !== null && intreg(p.numar_document) < nrPropriu)))
}

/**
 * Propunerea de km start pentru un pachet provizoriu.
 * @param {{pachete:object[], tronson:{id, km_start_m?}, pachet?:object|null}} p
 *   pachete = pachetele tronsonului (COLOANE_PACHETE_KM), citite complet; pachet = cel editat (null = pachet nou)
 * @returns {{valoare:number|null, motiv:'pachet_precedent'|'inceput_tronson'|'necunoscut', sursa:object|null,
 *            faraKm:number, suprapuse:number}}
 *   valoare = metri întregi (rotunjit la metru, ca poz_km_m); null = nu se poate propune (omul scrie km-ul);
 *   sursa = { id, cod, km_start_m, lungime, sfarsit } al pachetului precedent; faraKm = precedenți ignorați (fără km / lungime);
 *   suprapuse = precedenți care pornesc de la același km ca altul (km-ii vechi, dinaintea reparației, par neactualizați)
 */
export function propuneKmStart({ pachete, tronson, pachet = null } = {}) {
  const lista = candidati(pachete, tronson?.id ?? pachet?.tronson_id, pachet)
  const kmTronson = intreg(tronson?.km_start_m)
  // primul pachet de pe tronson: pornește de la începutul tronsonului
  if (!lista.length) {
    // un pachet existent fără număr de document nu are „precedenți” cunoscuți: nu ghicim (L18)
    if (pachet && intreg(pachet.numar_document) === null) return { valoare: null, motiv: 'necunoscut', sursa: null, faraKm: 0, suprapuse: 0 }
    return { valoare: kmTronson, motiv: kmTronson === null ? 'necunoscut' : 'inceput_tronson', sursa: null, faraKm: 0, suprapuse: 0 }
  }
  let sursa = null, faraKm = 0
  const peKm = new Map()
  for (const p of lista) {
    const km = intreg(p.km_start_m), l = numar(p.total_lungime_m)
    if (km === null || l === null || l < 0) { faraKm++; continue }
    peKm.set(km, (peKm.get(km) || 0) + 1)
    const sfarsit = km + l
    const s = { id: p.id, cod: p.cod_document_full || `pachetul ${p.id}`, km_start_m: km, lungime: l, sfarsit, numar_document: p.numar_document }
    if (!sursa || sfarsit > sursa.sfarsit
      || (sfarsit === sursa.sfarsit && (cmpId(s.numar_document, sursa.numar_document) > 0
        || (cmpId(s.numar_document, sursa.numar_document) === 0 && cmpId(s.id, sursa.id) > 0)))) sursa = s
  }
  let suprapuse = 0
  for (const n of peKm.values()) if (n > 1) suprapuse += n
  if (!sursa) return { valoare: null, motiv: 'necunoscut', sursa: null, faraKm, suprapuse }
  const { numar_document, ...farNr } = sursa // eslint-disable-line no-unused-vars
  return { valoare: Math.round(sursa.sfarsit), motiv: 'pachet_precedent', sursa: farNr, faraKm, suprapuse }
}

/** Textul propunerii, pentru om (fără termeni tehnici). */
export function textPropunere(pr) {
  if (!pr) return ''
  if (pr.motiv === 'pachet_precedent') {
    const s = pr.sursa
    let t = `Propunere: ${kmText(pr.valoare)} = sfârșitul pachetului ${s.cod} (pornește la ${kmText(s.km_start_m)}, ${String(Math.round(s.lungime * 100) / 100).replace('.', ',')} m).`
    if (pr.faraKm) t += ` ${pr.faraKm === 1 ? 'Un pachet anterior nu are' : `${pr.faraKm} pachete anterioare nu au`} km start și a${pr.faraKm === 1 ? '' : 'u'} fost ignorat${pr.faraKm === 1 ? '' : 'e'}.`
    if (pr.suprapuse) t += ` Atenție: ${pr.suprapuse} pachete anterioare pornesc de la același km — corectează-le întâi km-ul, în ordinea lor, ca propunerea să fie bună.`
    return t
  }
  if (pr.motiv === 'inceput_tronson') return `Propunere: ${kmText(pr.valoare)} = începutul tronsonului (primul pachet de pe tronson).`
  return pr.faraKm
    ? 'Nu se poate propune un km: pachetele anterioare nu au km start. Scrie km-ul pachetului.'
    : 'Nu se poate propune un km. Scrie km-ul pachetului.'
}

/**
 * Km-ul scris de om → metri întregi. Gol = null (pachet fără km; exportul IZO îl cere ulterior).
 * @returns {{valoare:number|null, avertisment?:string} | {eroare:string}}
 */
export function citesteKmStart(text, tronson = null) {
  const s = String(text ?? '').trim()
  if (!s) return { valoare: null }
  const v = parseKm(s)
  if (v === null) return { eroare: `km „${s}”: scrie-l ca km+metri (ex. 1+250) sau în metri (ex. 1250)` }
  const a = intreg(tronson?.km_start_m), b = intreg(tronson?.km_end_m)
  if ((a !== null && v < a) || (b !== null && v > b)) {
    return { valoare: v, avertisment: `km ${kmText(v)} iese din tronson (${a !== null ? kmText(a) : '?'} – ${b !== null ? kmText(b) : '?'}).` }
  }
  return { valoare: v }
}

// L05: rețea / timeout / 5xx / fără cod = nu știm dacă s-a scris. Statusul HTTP vine SEPARAT de `error` în răspunsul supabase-js
// ({ data, error, status }), deci se dă explicit (Jakarinos #1297 r1); status 0 / lipsă = cererea n-a primit răspuns.
const esteNecunoscut = (e, status) => {
  const st = Number(status ?? e?.status)
  if (!Number.isFinite(st) || st === 0 || st >= 500) return true
  if (!e) return true
  const cod = String(e.code ?? '')
  return !cod || /^(PGRST00\d|57014|40001|40P01|08\w{3})$/.test(cod)
}

/**
 * Schimbă km start al pachetului: UN singur UPDATE, cu CAS pe valoarea și versiunea citite (L01). Serverul recalculează, în
 * aceeași instrucțiune, pozițiile km ale tuturor rândurilor pachetului (atomic: ori tot, ori nimic).
 * @param {object} client  supabase
 * @param {{id, km_start_m, updated_at}} pachet  pachetul așa cum l-a văzut omul
 * @param {number|null} kmNou  metri întregi sau null
 * @returns {Promise<{stare:'ok'|'neschimbat'|'conflict'|'refuz'|'eroare'|'necunoscut', mesaj?:string}>}
 */
export async function salveazaKmStart(client, pachet, kmNou) {
  if (!pachet || pachet.id == null) return { stare: 'eroare', mesaj: 'Pachetul nu e încărcat.' }
  if (kmNou !== null && (!Number.isInteger(kmNou) || kmNou < 0)) return { stare: 'eroare', mesaj: 'Km-ul trebuie să fie un număr întreg de metri.' }
  const vechi = pachet.km_start_m ?? null
  if (vechi === kmNou) return { stare: 'neschimbat' }
  let q = client.from('executie_pachete_lansare').update({ km_start_m: kmNou }).eq('id', pachet.id)
  q = vechi === null ? q.is('km_start_m', null) : q.eq('km_start_m', vechi)
  q = pachet.updated_at == null ? q.is('updated_at', null) : q.eq('updated_at', pachet.updated_at)
  let res
  try { res = await q.select('id, km_start_m') } catch (e) { res = { data: null, error: e || {}, status: 0 } }
  const { data, error, status } = res || {}
  if (error) {
    if (esteNecunoscut(error, status)) return reconciliaza(client, pachet.id, kmNou, error)
    if (error.code === '42501') {
      return { stare: 'refuz', mesaj: /flux/i.test(String(error.message || ''))
        ? 'Tronsonul e în fluxul de montaj: km-ul pachetului nu se schimbă de aici.'
        : 'Nu ai drept de scriere pe acest proiect (Execuție).' }
    }
    return { stare: 'eroare', mesaj: `Km-ul nu s-a salvat: ${error.message || error.code}` }
  }
  if (!Array.isArray(data)) return reconciliaza(client, pachet.id, kmNou, null)
  // mesajul NU spune „reîncărcat”: reîncărcarea o face apelantul și o raportează separat (r1 P2)
  if (data.length === 0) return { stare: 'conflict', mesaj: 'Pachetul s-a schimbat între timp (alt utilizator sau altă fereastră); nimic salvat.' }
  if (data.length !== 1 || (data[0].km_start_m ?? null) !== kmNou) return reconciliaza(client, pachet.id, kmNou, null)
  return { stare: 'ok' }
}

// Răspuns pierdut / ciudat: recitim pachetul; km-ul cerut pe server = probabil scris de noi, dar NU îl declarăm „ok”
// (poate fi scris de altcineva): omul vede valoarea de pe server și decide.
async function reconciliaza(client, id, kmNou, error) {
  try {
    const { data, error: e2 } = await client.from('executie_pachete_lansare').select('id, km_start_m').eq('id', id).maybeSingle()
    if (e2 || !data) return { stare: 'necunoscut', mesaj: 'Nu știm dacă km-ul s-a salvat (legătura cu serverul s-a întrerupt). Reîncarcă pachetul și verifică km start.' }
    const peServer = data.km_start_m ?? null
    return { stare: 'necunoscut', mesaj: peServer === kmNou
      ? `Răspunsul serverului s-a pierdut; pe server km start este acum ${peServer === null ? 'gol' : kmText(peServer)} (cel cerut). Verifică pozițiile.`
      : `Km-ul nu pare salvat: pe server km start este ${peServer === null ? 'gol' : kmText(peServer)}.${error?.message ? ` (${error.message})` : ''}` }
  } catch {
    return { stare: 'necunoscut', mesaj: 'Nu știm dacă km-ul s-a salvat (legătura cu serverul s-a întrerupt). Reîncarcă pachetul și verifică km start.' }
  }
}

/**
 * Recitirea pachetului + a rândurilor lui după o încercare de salvare. Eroarea se raportează (L18), nu se ascunde ca „reîncărcat”.
 * @returns {Promise<{pachet:object, tevi:object[]} | {eroare:string}>}
 */
export async function recitestePachet(client, id) {
  try {
    const p = await client.from('executie_pachete_lansare').select('*').eq('id', id).maybeSingle()
    if (p.error || !p.data) return { eroare: p.error?.message || 'pachetul nu mai e vizibil' }
    // rândurile: keyset pe id până la pagina goală (L23), apoi ordinea din pachet
    const tevi = await paginareKeyset((ultim, pas) => {
      let q = client.from('executie_tevi').select('*').eq('pachet_id', id)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
    tevi.sort((a, b) => (a.poz_in_pachet ?? Infinity) - (b.poz_in_pachet ?? Infinity) || a.id - b.id)
    return { pachet: p.data, tevi }
  } catch (e) {
    return { eroare: e?.message || String(e) }
  }
}

/**
 * Ce se întâmplă la schimbare (textul arătat omului ÎNAINTE de salvare).
 * @param {{vechi:number|null, nou:number|null, nrRanduri:number, areExportIzo:boolean|null, status?:string}} p
 *   areExportIzo: true / false / null = nu se știe (arhiva nu s-a putut citi)
 * @returns {string[]}
 */
export function efecteSchimbare({ vechi, nou, nrRanduri, areExportIzo, status }) {
  const e = []
  if (nou === null) e.push(`Pozițiile km ale celor ${nrRanduri} rânduri se golesc (fără km start nu se pot calcula).`)
  else if (vechi === null) e.push(`Pozițiile km ale celor ${nrRanduri} rânduri se calculează de la ${kmText(nou)}.`)
  else {
    const d = nou - vechi
    e.push(`Pozițiile km ale celor ${nrRanduri} rânduri se mută cu ${d > 0 ? '+' : '−'}${Math.abs(d)} m (recalculate pe server, toate odată).`)
  }
  e.push('Km-ul rămâne provizoriu: ridicarea topo îl corectează la final.')
  if (areExportIzo === true) e.push('Ultimul export IZO al pachetului va apărea „depășit”: trebuie refăcut.')
  else if (areExportIzo !== false) e.push('Dacă pachetul are un export IZO, acesta va apărea „depășit” și trebuie refăcut (exporturile nu s-au putut citi acum).')
  e.push('Buletinele NDT nu se schimbă (se leagă de codul sudurii, nu de km); clasa de locație și comparația cu dosarul de suduri se reiau cu noii km.')
  if (status && status !== 'draft' && status !== 'respins') e.push('Pachetul a fost deja trimis / aprobat la beneficiar: documentul trimis rămâne cu km-ul vechi.')
  return e
}
