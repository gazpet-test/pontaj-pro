// ════════════════════════════════════════════════════════════════════════
// IZOMETRIE — „Export INVENTAR după lansare” pe pachet: citirea fotografiei + exportul (Excel, Storage, înregistrare)
// ════════════════════════════════════════════════════════════════════════
// Contractul BD (aplicat): 20270114a / 20270115b / 20270116a / 20270124a — fn_sud_drept, fn_sud_amprenta_pachet,
// fn_sud_export_deblocheaza, fn_sud_export_inregistreaza(p_pachet, 'inventar', fotografie, deblocare, fisier). Clientul doar citește
// (RLS) și cheamă aceste funcții; la tip 'inventar' serverul recitește sub lock-ul pachetului pozițiile active, sursa claselor și
// amprentele TUTUROR pachetelor tronsonului și refuză cu 40001 la orice diferență (R6).
// Logica pură: src/lib/izoExportInventar.js + src/exportInventarXlsx.js. Tiparul: exportul IZO (src/izoExportIzoBd.js).

import { paginareKeyset } from './hrDeciziiUtil.js'
import { drept, amprentaPachetServer, definitiva, LIMITA_FISIER_STORAGE } from './izoExportIzoBd.js'
import { generateInventarXlsx } from './exportInventarXlsx.js'
import { TIP_EXPORT_INVENTAR, TIP_EXPORT_INVENTAR_TRONSON, TIP_DOCUMENT_INVENTAR, OBSERVATII_INVENTAR, numeExportInventar, lipsuriNerezolvate } from './lib/izoExportInventar.js'

const BUCKET_PACHETE = 'executie-pachete-pdf'
// fișierul urcă drept application/octet-stream (tipul permis în bucket pentru exporturi), cu numele .xlsx
export const MIME_INVENTAR_STORAGE = 'application/octet-stream'
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const BUCATA_IN = 100   // id-uri pe bucăți în .in() (URL scurt)

const mesaj = e => (e && (e.message || e.error_description)) || String(e)
const bucati = (l, n) => { const o = []; for (let i = 0; i < l.length; i += n) o.push(l.slice(i, i + n)); return o }
const acelasi = (a, b) => String(a) === String(b)
// antetul pachetului folosit la evaluare (ordinea pe tronson, revizia activă, codul din nume, starea)
const COLOANE_ANTET = 'id, proiect_id, tronson_id, cod_document_full, revizie, km_start_m, total_lungime_m, status, updated_at'
const cheieAntet = p => JSON.stringify(COLOANE_ANTET.split(', ').map(c => (p?.[c] === undefined ? null : p[c])))

/** Ultimul export INVENTAR înregistrat pe pachet (sud_exporturi), sau null. */
export async function citesteUltimExportInventar(sb, pachetId, tronsonId = null) {
  const { data, error } = await sb.from('sud_exporturi').select('id, fotografie, incomplet, creat_la')
    .eq(tronsonId == null ? 'pachet_id' : 'tronson_id', tronsonId ?? pachetId).eq('tip', tronsonId == null ? TIP_EXPORT_INVENTAR : TIP_EXPORT_INVENTAR_TRONSON)
    .order('creat_la', { ascending: false }).order('id', { ascending: false }).limit(1)
  if (error) return { eroare: mesaj(error) }
  return { data: data?.[0] || null }
}

/**
 * Fotografia exportului INVENTAR, citită O DATĂ la deschiderea ferestrei (R6): dreptul, TOATE pachetele tronsonului (și reviziile vechi:
 * serverul le compară pe toate), amprenta fiecăruia de pe server (ÎNAINTEA antetelor și rândurilor folosite: o schimbare după ea = 40001
 * la înregistrare; antetele se recitesc după amprente și se compară cu lista inițială — diferență = ok:false, surseSchimbate), rândurile lor, buletinele confirmate (id + versiune), sudurile eliminate active, metodele, pozițiile confirmate active, sursa claselor
 * confirmată + intervalele ei (sursa recitită după intervale) și ultimul export inventar. Listele = keyset până la pagina goală (L23).
 * O eroare pe o sursă = ok:false (necunoscut ≠ gol, L18); amprentele lipsă = eroareAmprente (exportul rămâne blocat).
 * @returns {Promise<{ok:boolean, eroare?:string, drept, pachete, amprente, eroareAmprente?, buletine, eliminate, metode, coordonate,
 *   clase:{sursa, intervale}, ultimExport, eroareUltimExport?}>}
 */
export async function citesteFotografieInventar(sb, { proiectId, tronsonId, pachetId, totTronsonul = false }) {
  const dr = { citire: await drept(sb, proiectId, 'citire'), scriere: await drept(sb, proiectId, 'scriere'), export: await drept(sb, proiectId, 'export') }
  const baza = { drept: dr, pachete: [], amprente: {}, buletine: [], eliminate: [], metode: null, coordonate: [], clase: { sursa: null, intervale: [] }, ultimExport: null }
  if (dr.citire === false) return { ...baza, ok: false, eroare: 'nu ai drept de citire pe pachetele proiectului' }
  if (dr.citire !== true) return { ...baza, ok: false, eroare: 'dreptul de citire nu s-a putut verifica' }
  try {
    // 1. pachetele tronsonului (toate reviziile; serverul compară mulțimea întreagă) — doar lista pentru amprente
    const citesteCapete = async () => {
      const l = await paginareKeyset((ultim, pas) => {
        let q = sb.from('executie_pachete_lansare')
          .select(COLOANE_ANTET)
          .eq('tronson_id', tronsonId).eq('proiect_id', proiectId)
        if (ultim != null) q = q.gt('id', ultim)
        return q.order('id').limit(pas)
      })
      for (const p of l) if (!acelasi(p.tronson_id, tronsonId) || !acelasi(p.proiect_id, proiectId)) throw new Error(`pachetul ${p.id} nu e pe acest tronson`)
      return l
    }
    const lista = await citesteCapete()
    // 2. amprentele serverului, înaintea antetelor și rândurilor folosite (doar cu drept de export: fn_sud_amprenta_pachet îl cere)
    const amprente = {}
    let eroareAmprente
    if (dr.export === true) {
      for (const p of lista) {
        const a = await amprentaPachetServer(sb, p.id)
        if (a.amprenta) amprente[String(p.id)] = a.amprenta
        else { eroareAmprente = a.eroare; break }
      }
    } else eroareAmprente = dr.export === false ? 'fără drept de export' : 'dreptul de export nu s-a putut verifica'
    // 2b. antetele recitite DUPĂ amprente (Jakarinos #1251 r1 P1): evaluarea folosește DOAR această citire. O schimbare (km start, revizie,
    //     cod, pachet nou / scos) între lista de la pasul 1 și ea = sursele s-au schimbat (echivalentul local al lui 40001); una de după
    //     ea face amprenta veche → serverul dă 40001 la înregistrare. Așa evaluarea și fotografia trimisă descriu aceeași stare.
    const capete = await citesteCapete()
    if (capete.length !== lista.length || capete.some((p, i) => cheieAntet(p) !== cheieAntet(lista[i]))) {
      return { ...baza, ok: false, surseSchimbate: true, cod: '40001', eroare: 'pachetele tronsonului s-au schimbat în timpul citirii (antet, revizie sau km start) — redeschide fereastra' }
    }
    // 3. rândurile tuturor pachetelor (elementul aval vine și din pachetul următor, R7)
    const tevi = []
    for (const ids of bucati(capete.map(p => p.id), BUCATA_IN)) {
      for (const r of await paginareKeyset((ultim, pas) => {
        let q = sb.from('executie_tevi').select('*').in('pachet_id', ids)
        if (ultim != null) q = q.gt('id', ultim)
        return q.order('id').limit(pas)
      })) tevi.push(r)   // fără push(...): tronsoanele mari dau RangeError
    }
    const peId = new Map(capete.map(p => [String(p.id), { ...p, tevi: [] }]))
    for (const r of tevi) {
      const p = peId.get(String(r.pachet_id))
      if (!p) throw new Error(`rândul ${r.id} nu e dintr-un pachet al tronsonului`)
      p.tevi.push(r)
    }
    // 4. sursele exportului IZO, aceleași în fotografie (serverul le compară și la tipul inventar)
    const buletine = await paginareKeyset((ultim, pas) => {
      let q = sb.from('sud_buletine').select('id, versiune, tronson_id, metoda, numar, data_buletin, stare')
        .eq('tronson_id', tronsonId).eq('stare', 'confirmat')
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
    for (const b of buletine) if (!acelasi(b.tronson_id, tronsonId) || b.stare !== 'confirmat') throw new Error(`buletinul ${b.id} nu e confirmat pe acest tronson`)
    const eliminate = await paginareKeyset((ultim, pas) => {
      let q = sb.from('sud_suduri_eliminate').select('id, cheie').eq('tronson_id', tronsonId).eq('activ', true)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
    const m = await sb.from('sud_metode_proiect').select('metode').eq('proiect_id', proiectId).maybeSingle()
    if (m.error) throw m.error
    if (m.data && !Array.isArray(m.data.metode)) throw new Error('metodele proiectului au alt format')
    const metode = m.data ? m.data.metode : null
    // 5. pozițiile confirmate active (o singură poziție activă pe sudură: UNIQUE în BD)
    const coordonate = await paginareKeyset((ultim, pas) => {
      let q = sb.from('sud_coordonate').select('id, tronson_id, proiect_id, cheie, x, y, z, stare')
        .eq('tronson_id', tronsonId).eq('proiect_id', proiectId).eq('stare', 'activ')
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
    for (const c of coordonate) if (!acelasi(c.tronson_id, tronsonId) || c.stare !== 'activ') throw new Error(`poziția ${c.id} nu e activă pe acest tronson`)
    // 6. clasele: sursa confirmată (cel mult una), intervalele ei neanulate, apoi sursa recitită (anulată / înlocuită între timp = eroare)
    const citesteSursa = async () => {
      const s = await sb.from('sud_clase_surse').select('id, versiune, stare').eq('tronson_id', tronsonId).eq('proiect_id', proiectId)
        .eq('stare', 'confirmat').order('id').limit(2)
      if (s.error) throw s.error
      if ((s.data || []).length > 1) throw new Error('tronsonul are două surse de clase confirmate')
      return s.data?.[0] || null
    }
    const sursa = await citesteSursa()
    let intervale = []
    if (sursa) {
      intervale = await paginareKeyset((ultim, pas) => {
        let q = sb.from('sud_clase_interval').select('id, sursa_id, ordine, km_de, km_pana, clasa, anulat').eq('sursa_id', sursa.id).eq('anulat', false)
        if (ultim != null) q = q.gt('id', ultim)
        return q.order('id').limit(pas)
      })
      for (const i of intervale) if (!acelasi(i.sursa_id, sursa.id) || i.anulat !== false) throw new Error(`intervalul ${i.id} nu e al sursei confirmate`)
    }
    const sursa2 = await citesteSursa()
    if ((sursa?.id ?? null) !== (sursa2?.id ?? null) || (sursa?.versiune ?? null) !== (sursa2?.versiune ?? null)) {
      throw new Error('clasele de locație s-au schimbat în timpul citirii — redeschide fereastra')
    }
    const out = { ...baza, ok: true, pachete: [...peId.values()], amprente, buletine, eliminate, metode, coordonate, clase: { sursa, intervale } }
    if (eroareAmprente) out.eroareAmprente = eroareAmprente
    // 7. ultimul export inventar al pachetului („export depășit”, R6); necitit = eroare separată, nu „niciun export”
    const u = await citesteUltimExportInventar(sb, pachetId, totTronsonul ? tronsonId : null)
    if (u.eroare) out.eroareUltimExport = u.eroare
    else out.ultimExport = u.data
    return out
  } catch (e) {
    return { ...baza, ok: false, eroare: mesaj(e) }
  }
}

// numele afișat al fișierului din calea lui („<pachet>/<zi>_<cheie>_<nume>”, scrisă de executaExportInventar)
export const numeDinCale = cale => {
  const baza = String(cale || '').split('/').pop() || ''
  const m = /^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9a-z]+_(.+)$/.exec(baza)
  return m ? m[1] : baza
}
const dataDesc = (a, b) => String(b.la || '').localeCompare(String(a.la || '')) || (Number(b.id) - Number(a.id))

/**
 * Istoricul exporturilor INVENTAR ale pachetului: rândurile din executie_pachete_documente (tip „altul” + observația exportului) ȘI
 * exporturile înregistrate în sud_exporturi (tip 'inventar') care n-au rând de document pe aceeași cale (Jakarinos #1251 r1 P2: rândul
 * de istoric n-a fost scris / înregistrarea s-a confirmat abia la reconciliere) — acestea apar „fără document”, cu descărcare și
 * recuperare (recupereazaDocumentInventar). Ambele liste = keyset până la pagina goală (L23); documentele dublate pe aceeași cale
 * apar o singură dată (cel mai nou). Exporturile necitite = eroareExporturi separată (necunoscut ≠ „toate au document”, L18).
 * @returns {Promise<{data:object[], faraDocument:object[], eroareExporturi?:string} | {eroare:string}>}
 */
export async function citesteIstoricInventar(sb, pachetId, tronsonId = null) {
  let docs
  try {
    docs = await paginareKeyset((ultim, pas) => {
      let q = sb.from('executie_pachete_documente').select('*')
        .eq('pachet_id', pachetId).eq('tip_document', TIP_DOCUMENT_INVENTAR).like('observatii', `${OBSERVATII_INVENTAR}%`)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
  } catch (e) { return { eroare: mesaj(e) } }
  const caiDoc = new Set()
  const data = docs.filter(d => acelasi(d.pachet_id, pachetId))
    .sort((a, b) => dataDesc({ la: a.uploadat_la, id: a.id }, { la: b.uploadat_la, id: b.id }))
    .filter(d => { if (!d.fisier_path) return true; if (caiDoc.has(d.fisier_path)) return false; caiDoc.add(d.fisier_path); return true })
  let exporturi
  try {
    exporturi = await paginareKeyset((ultim, pas) => {
      let q = sb.from('sud_exporturi').select('id, pachet_id, tip, incomplet, fisier_path, creat_la')
        .eq('pachet_id', pachetId).eq('tip', TIP_EXPORT_INVENTAR)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
  } catch (e) { return { data, faraDocument: [], eroareExporturi: mesaj(e) } }
  const faraDocument = exporturi
    .filter(x => acelasi(x.pachet_id, pachetId) && x.tip === TIP_EXPORT_INVENTAR && !caiDoc.has(x.fisier_path))
    .map(x => ({ exportId: x.id, id: x.id, pachet_id: x.pachet_id, fisier_path: x.fisier_path || null, fisier_nume: x.fisier_path ? numeDinCale(x.fisier_path) : null,
      incomplet: x.incomplet === true, creat_la: x.creat_la, recuperabil: caleExportValida(x.fisier_path, pachetId) }))
    .sort((a, b) => dataDesc({ la: a.creat_la, id: a.id }, { la: b.creat_la, id: b.id }))
  if (tronsonId != null) {
    try {
      const cumulative = await paginareKeyset((ultim, pas) => {
        let q = sb.from('sud_exporturi').select('id, tronson_id, tip, incomplet, fisier_path, creat_la')
          .eq('tronson_id', tronsonId).eq('tip', TIP_EXPORT_INVENTAR_TRONSON)
        if (ultim != null) q = q.gt('id', ultim)
        return q.order('id').limit(pas)
      })
      for (const x of cumulative) data.push({ id: `tronson-${x.id}`, tip: x.tip, fisier_path: x.fisier_path,
        fisier_nume: numeDinCale(x.fisier_path), uploadat_la: x.creat_la,
        observatii: `Tot tronsonul${x.incomplet ? ' — cu deblocare MP' : ''}` })
      data.sort((a, b) => dataDesc({ la: a.uploadat_la, id: a.id }, { la: b.uploadat_la, id: b.id }))
    } catch (e) { return { data, faraDocument, eroareExporturi: mesaj(e) } }
  }
  return { data, faraDocument }
}

// calea unui export inventar: un singur fișier direct în dosarul pachetului, .xlsx, fără segmente goale / „..”
const caleExportValida = (cale, pachetId) => typeof cale === 'string' && cale.length <= 500 && /\.xlsx$/i.test(cale)
  && cale.split('/').length === 2 && cale.startsWith(`${pachetId}/`) && !cale.split('/').some(s => !s || s === '.' || s === '..')

/** Fișierul din Storage: { exista, marime } ; listare eșuată = { exista: null } (necunoscut). */
async function fisierInStorage(st, cale) {
  const i = cale.lastIndexOf('/')
  const dir = cale.slice(0, i), baza = cale.slice(i + 1)
  try {
    const { data, error } = await st.list(dir, { search: baza, limit: 100 })
    if (error || !Array.isArray(data)) return { exista: null }
    const o = data.find(x => x?.name === baza)
    return o ? { exista: true, marime: Number.isFinite(Number(o.metadata?.size)) ? Number(o.metadata.size) : null } : { exista: false }
  } catch { return { exista: null } }
}

/**
 * Recuperarea unui export inventar înregistrat fără rând în istoric: re-scrie rândul din executie_pachete_documente pentru fișierul DEJA
 * urcat și înregistrat (nimic nou generat, nimic șters). Pași: exportul recitit din sud_exporturi (al pachetului, tip inventar, aceeași
 * cale) → rândul de istoric pe cale încă lipsă (altfel = deja recuperat, fără dublură) → fișierul există în Storage → insert.
 * @param {object} exp  rândul „faraDocument” din citesteIstoricInventar
 * @returns {Promise<{ok:true, deja?:boolean} | {ok:false, eroare:string}>}
 */
export async function recupereazaDocumentInventar(sb, exp) {
  const pachetId = exp?.pachet_id
  if (!caleExportValida(exp?.fisier_path, pachetId)) return { ok: false, eroare: 'Exportul nu are o cale de fișier validă: nu se poate recupera.' }
  const x = await sb.from('sud_exporturi').select('id, pachet_id, tip, incomplet, fisier_path')
    .eq('id', exp.exportId).eq('pachet_id', pachetId).eq('tip', TIP_EXPORT_INVENTAR).limit(2)
  if (x.error) return { ok: false, eroare: 'Exportul nu s-a putut reciti: ' + mesaj(x.error) }
  const e = (x.data || [])[0]
  if ((x.data || []).length !== 1 || !acelasi(e.pachet_id, pachetId) || e.fisier_path !== exp.fisier_path) return { ok: false, eroare: 'Exportul nu mai corespunde (alt pachet / altă cale): redeschide fereastra.' }
  const d = await sb.from('executie_pachete_documente').select('id').eq('pachet_id', pachetId).eq('fisier_path', e.fisier_path).limit(1)
  if (d.error) return { ok: false, eroare: 'Istoricul nu s-a putut verifica: ' + mesaj(d.error) }
  if (d.data?.length) return { ok: true, deja: true }
  const f = await fisierInStorage(sb.storage.from(BUCKET_PACHETE), e.fisier_path)
  if (f.exista === null) return { ok: false, eroare: 'Fișierul exportului nu s-a putut verifica în Storage: nu s-a scris nimic, reîncearcă.' }
  if (!f.exista) return { ok: false, eroare: 'Fișierul exportului nu mai există în Storage: nu se poate recupera.' }
  const { data: auth } = await sb.auth.getUser()
  const ins = await sb.from('executie_pachete_documente').insert({
    pachet_id: pachetId, tip_document: TIP_DOCUMENT_INVENTAR, fisier_path: e.fisier_path, fisier_nume: numeDinCale(e.fisier_path),
    fisier_size_bytes: f.marime ?? null, mime_type: MIME_XLSX,
    observatii: `${OBSERVATII_INVENTAR}${e.incomplet === true ? ' — cu deblocare MP' : ''}: recuperat din exportul înregistrat #${e.id}`,
    uploadat_de: auth?.user?.id || null,
  })
  if (ins.error) {
    if (definitiva(ins.error)) return { ok: false, eroare: 'Rândul din istoric a fost refuzat: ' + mesaj(ins.error) }
    // rețea / 5xx = necunoscut (L05): reîncercarea verifică întâi rândul pe cale, deci nu-l dublează
    return { ok: false, eroare: 'Rândul din istoric nu s-a putut confirma (' + mesaj(ins.error) + '): reîncarcă istoricul.' }
  }
  return { ok: true }
}

/**
 * Exportul: Excel din evaluarea ferestrei (aceeași citire ca verificarea) → (deblocarea MP) → Storage → fn_sud_export_inregistreaza
 * (tip 'inventar', cu fotografia folosită) → rândul în istoric. Nimic nu se descarcă local neînregistrat.
 * @param {object} p
 * @param {object} p.pachet  pachetul din fereastră (id, cod_document_full, revizie)
 * @param {object} p.evaluare  evalueazaExportInventar (randuri, verificare, fotografie)
 * @param {boolean} p.incomplet  true = cu deblocarea MP-ului pentru EXACT lipsurile din fotografie
 * @returns {Promise<{ok:true, bytes:Uint8Array, nume:string, storagePath:string, exportId, avertisment?:string}
 *   | {ok:false, eroare:string, surseSchimbate?:boolean}>}
 */
export async function executaExportInventar(sb, { pachet, evaluare, incomplet, motiv, genereazaXlsx = generateInventarXlsx, acum = new Date(), uniq, limita = LIMITA_FISIER_STORAGE }) {
  const fotografie = evaluare?.fotografie
  const cumulativ = fotografie?.tip === TIP_EXPORT_INVENTAR_TRONSON
  const tinta = cumulativ ? { p_tronson: fotografie.tronson.id } : { p_pachet: pachet?.id, p_tip: TIP_EXPORT_INVENTAR }
  if (!fotografie) return { ok: false, eroare: 'Fotografia surselor lipsește: redeschide fereastra.' }
  if (!pachet || (cumulativ ? !acelasi(pachet.tronson_id, fotografie.tronson?.id) || !fotografie.pachete.some(p => acelasi(p.id, pachet.id)) : !acelasi(pachet.id, fotografie.pachet?.id))) return { ok: false, surseSchimbate: true, eroare: 'Fereastra e a altui pachet: redeschide-o.' }
  if (evaluare.verificare.blocaje.length) return { ok: false, eroare: 'Exportul are blocaje fără deblocare.' }
  if (!incomplet && fotografie.lipsuri_blocante.length) return { ok: false, eroare: 'Exportul are lipsuri: e nevoie de deblocarea managerului de proiect.' }
  if (incomplet && !fotografie.lipsuri_blocante.length) return { ok: false, eroare: 'Nu există lipsuri de deblocat.' }
  const motivCurat = String(motiv || '').trim()

  // 1. Excel-ul (înainte de orice scriere: o generare eșuată nu lasă nimic în urmă)
  const nume = numeExportInventar(pachet, { incomplet: lipsuriNerezolvate(evaluare.verificare).length > 0, tronson: cumulativ ? fotografie.tronson : null })
  let bytes
  try {
    bytes = await genereazaXlsx({ lot: null, randuri: evaluare.randuri })
  } catch (e) { return { ok: false, eroare: 'Generarea Excel-ului: ' + mesaj(e) } }
  if (!(bytes instanceof Uint8Array) || !bytes.length) return { ok: false, eroare: 'Generarea Excel-ului a dat un fișier gol.' }
  if (bytes.length > limita) return { ok: false, eroare: `Excel-ul are ${bytes.length} octeți, peste limita serverului: nu s-a scris nimic.` }

  // 2. deblocarea MP-ului (doar la incomplet), pentru EXACT lipsurile din fotografie
  let deblocareId = null
  if (incomplet) {
    const d = await sb.rpc(cumulativ ? 'fn_sud_export_tronson_deblocheaza' : 'fn_sud_export_deblocheaza', { ...tinta, p_motiv: motivCurat, p_lipsuri: fotografie.lipsuri_blocante })
    if (d.error) return { ok: false, eroare: 'Deblocarea a fost refuzată: ' + mesaj(d.error) }
    if (d.data === null || d.data === undefined) return { ok: false, eroare: 'Deblocarea nu a întors un număr: nu s-a scris nimic, reîncearcă.' }
    deblocareId = d.data
  }

  // 3. Storage (cale unică; fără suprascriere)
  const ts = acum.toISOString().slice(0, 10)
  const cheie = uniq || Math.random().toString(36).slice(2, 10)
  const storagePath = `${pachet.id}/${ts}_${cheie}_${nume}`
  const st = sb.storage.from(BUCKET_PACHETE)
  const up = await st.upload(storagePath, new Blob([bytes], { type: MIME_INVENTAR_STORAGE }), { contentType: MIME_INVENTAR_STORAGE, upsert: false })
  if (up.error) return { ok: false, eroare: `Încărcarea Excel-ului a eșuat (${mesaj(up.error)}); nu s-a înregistrat nimic, reîncearcă.` }
  const scoate = async () => { try { await st.remove([storagePath]) } catch { /* fișier orfan: îl curăță politica bucket-ului */ } }

  // 4. înregistrarea cu fotografia folosită: serverul o compară cu starea curentă sub lock (40001 = sursele s-au schimbat)
  const reg = await sb.rpc(cumulativ ? 'fn_sud_export_tronson_inregistreaza' : 'fn_sud_export_inregistreaza', { ...tinta, p_fotografie: fotografie, p_deblocare_id: deblocareId, p_fisier_path: storagePath })
  let exportId = reg.data
  if (reg.error) {
    if (definitiva(reg.error)) {
      // refuz cert: nimic înregistrat → fișierul urcat e orfan și se poate scoate (L02: doar după rezultat dovedit)
      await scoate()
      if (String(reg.error.code) === '40001') return { ok: false, surseSchimbate: true, eroare: 'Sursele s-au schimbat — redeschide fereastra de export.' }
      return { ok: false, eroare: 'Exportul a fost refuzat: ' + mesaj(reg.error) }
    }
    // rețea / 5xx = necunoscut (L05): fișierul rămâne; recitesc dacă exportul a ajuns totuși în BD (calea e unică)
    const u = await sb.from('sud_exporturi').select('id').eq(cumulativ ? 'tronson_id' : 'pachet_id', cumulativ ? fotografie.tronson.id : pachet.id).eq('tip', cumulativ ? TIP_EXPORT_INVENTAR_TRONSON : TIP_EXPORT_INVENTAR).eq('fisier_path', storagePath).limit(1)
    if (!u.error && u.data?.length) exportId = u.data[0].id
    else return { ok: false, eroare: 'Înregistrarea exportului nu s-a putut confirma (' + mesaj(reg.error) + '). Verifică istoricul înainte de a reîncerca: un export înregistrat apare acolo, și fără document.' }
  }

  if (exportId == null) return { ok: false, eroare: 'Înregistrarea exportului nu a întors un număr. Verifică istoricul înainte de a reîncerca.' }

  // 5. istoricul documentelor pachetului
  // Cumulativul apare direct din sud_exporturi: nu aparține documentelor unui singur pachet.
  if (cumulativ) return { ok: true, bytes, nume, storagePath, exportId }
  let avertisment
  const { data: auth } = await sb.auth.getUser()
  const nr = evaluare.randuri.length
  const ins = await sb.from('executie_pachete_documente').insert({
    pachet_id: pachet.id, tip_document: TIP_DOCUMENT_INVENTAR, fisier_path: storagePath, fisier_nume: nume,
    fisier_size_bytes: bytes.length, mime_type: MIME_XLSX,
    observatii: `${OBSERVATII_INVENTAR}${incomplet ? ' — cu deblocare MP' : ''}: ${nr} suduri`,
    uploadat_de: auth?.user?.id || null,
  })
  if (ins.error) avertisment = 'Exportul e înregistrat, dar rândul din istoric n-a fost scris (' + mesaj(ins.error) + '): apare în istoricul ferestrei „fără document”, de unde se descarcă sau se recuperează.'
  return { ok: true, bytes, nume, storagePath, exportId, avertisment }
}
