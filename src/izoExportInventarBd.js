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
import { TIP_EXPORT_INVENTAR, TIP_DOCUMENT_INVENTAR, OBSERVATII_INVENTAR, numeExportInventar, lipsuriNerezolvate } from './lib/izoExportInventar.js'

const BUCKET_PACHETE = 'executie-pachete-pdf'
// fișierul urcă drept application/octet-stream (tipul permis în bucket pentru exporturi), cu numele .xlsx
export const MIME_INVENTAR_STORAGE = 'application/octet-stream'
const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const BUCATA_IN = 100   // id-uri pe bucăți în .in() (URL scurt)

const mesaj = e => (e && (e.message || e.error_description)) || String(e)
const bucati = (l, n) => { const o = []; for (let i = 0; i < l.length; i += n) o.push(l.slice(i, i + n)); return o }
const acelasi = (a, b) => String(a) === String(b)

/** Ultimul export INVENTAR înregistrat pe pachet (sud_exporturi), sau null. */
export async function citesteUltimExportInventar(sb, pachetId) {
  const { data, error } = await sb.from('sud_exporturi').select('id, fotografie, incomplet, creat_la')
    .eq('pachet_id', pachetId).eq('tip', TIP_EXPORT_INVENTAR)
    .order('creat_la', { ascending: false }).order('id', { ascending: false }).limit(1)
  if (error) return { eroare: mesaj(error) }
  return { data: data?.[0] || null }
}

/**
 * Fotografia exportului INVENTAR, citită O DATĂ la deschiderea ferestrei (R6): dreptul, TOATE pachetele tronsonului (și reviziile vechi:
 * serverul le compară pe toate), amprenta fiecăruia de pe server (ÎNAINTEA rândurilor: o schimbare după ea = 40001 la înregistrare),
 * rândurile lor, buletinele confirmate (id + versiune), sudurile eliminate active, metodele, pozițiile confirmate active, sursa claselor
 * confirmată + intervalele ei (sursa recitită după intervale) și ultimul export inventar. Listele = keyset până la pagina goală (L23).
 * O eroare pe o sursă = ok:false (necunoscut ≠ gol, L18); amprentele lipsă = eroareAmprente (exportul rămâne blocat).
 * @returns {Promise<{ok:boolean, eroare?:string, drept, pachete, amprente, eroareAmprente?, buletine, eliminate, metode, coordonate,
 *   clase:{sursa, intervale}, ultimExport, eroareUltimExport?}>}
 */
export async function citesteFotografieInventar(sb, { proiectId, tronsonId, pachetId }) {
  const dr = { citire: await drept(sb, proiectId, 'citire'), scriere: await drept(sb, proiectId, 'scriere'), export: await drept(sb, proiectId, 'export') }
  const baza = { drept: dr, pachete: [], amprente: {}, buletine: [], eliminate: [], metode: null, coordonate: [], clase: { sursa: null, intervale: [] }, ultimExport: null }
  if (dr.citire === false) return { ...baza, ok: false, eroare: 'nu ai drept de citire pe pachetele proiectului' }
  if (dr.citire !== true) return { ...baza, ok: false, eroare: 'dreptul de citire nu s-a putut verifica' }
  try {
    // 1. pachetele tronsonului (toate reviziile; serverul compară mulțimea întreagă)
    const capete = await paginareKeyset((ultim, pas) => {
      let q = sb.from('executie_pachete_lansare')
        .select('id, proiect_id, tronson_id, cod_document_full, revizie, km_start_m, total_lungime_m, status, updated_at')
        .eq('tronson_id', tronsonId).eq('proiect_id', proiectId)
      if (ultim != null) q = q.gt('id', ultim)
      return q.order('id').limit(pas)
    })
    for (const p of capete) if (!acelasi(p.tronson_id, tronsonId) || !acelasi(p.proiect_id, proiectId)) throw new Error(`pachetul ${p.id} nu e pe acest tronson`)
    // 2. amprentele serverului, înaintea rândurilor (doar cu drept de export: fn_sud_amprenta_pachet îl cere)
    const amprente = {}
    let eroareAmprente
    if (dr.export === true) {
      for (const p of capete) {
        const a = await amprentaPachetServer(sb, p.id)
        if (a.amprenta) amprente[String(p.id)] = a.amprenta
        else { eroareAmprente = a.eroare; break }
      }
    } else eroareAmprente = dr.export === false ? 'fără drept de export' : 'dreptul de export nu s-a putut verifica'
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
    const u = await citesteUltimExportInventar(sb, pachetId)
    if (u.eroare) out.eroareUltimExport = u.eroare
    else out.ultimExport = u.data
    return out
  } catch (e) {
    return { ...baza, ok: false, eroare: mesaj(e) }
  }
}

/**
 * Istoricul exporturilor INVENTAR ale pachetului (executie_pachete_documente, tip „altul” + observația exportului).
 * @returns {Promise<{data:object[]} | {eroare:string}>}
 */
export async function citesteIstoricInventar(sb, pachetId) {
  const { data, error } = await sb.from('executie_pachete_documente').select('*')
    .eq('pachet_id', pachetId).eq('tip_document', TIP_DOCUMENT_INVENTAR).like('observatii', `${OBSERVATII_INVENTAR}%`)
    .order('uploadat_la', { ascending: false }).order('id', { ascending: false }).limit(200)
  if (error) return { eroare: mesaj(error) }
  return { data: data || [] }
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
  if (!fotografie) return { ok: false, eroare: 'Fotografia surselor lipsește: redeschide fereastra.' }
  if (!pachet || !acelasi(pachet.id, fotografie.pachet?.id)) return { ok: false, surseSchimbate: true, eroare: 'Fereastra e a altui pachet: redeschide-o.' }
  if (evaluare.verificare.blocaje.length) return { ok: false, eroare: 'Exportul are blocaje fără deblocare.' }
  if (!incomplet && fotografie.lipsuri_blocante.length) return { ok: false, eroare: 'Exportul are lipsuri: e nevoie de deblocarea managerului de proiect.' }
  if (incomplet && !fotografie.lipsuri_blocante.length) return { ok: false, eroare: 'Nu există lipsuri de deblocat.' }
  const motivCurat = String(motiv || '').trim()

  // 1. Excel-ul (înainte de orice scriere: o generare eșuată nu lasă nimic în urmă)
  const nume = numeExportInventar(pachet, { incomplet: lipsuriNerezolvate(evaluare.verificare).length > 0 })
  let bytes
  try {
    bytes = await genereazaXlsx({ lot: null, randuri: evaluare.randuri })
  } catch (e) { return { ok: false, eroare: 'Generarea Excel-ului: ' + mesaj(e) } }
  if (!(bytes instanceof Uint8Array) || !bytes.length) return { ok: false, eroare: 'Generarea Excel-ului a dat un fișier gol.' }
  if (bytes.length > limita) return { ok: false, eroare: `Excel-ul are ${bytes.length} octeți, peste limita serverului: nu s-a scris nimic.` }

  // 2. deblocarea MP-ului (doar la incomplet), pentru EXACT lipsurile din fotografie
  let deblocareId = null
  if (incomplet) {
    const d = await sb.rpc('fn_sud_export_deblocheaza', { p_pachet: pachet.id, p_tip: TIP_EXPORT_INVENTAR, p_motiv: motivCurat, p_lipsuri: fotografie.lipsuri_blocante })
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
  const reg = await sb.rpc('fn_sud_export_inregistreaza', { p_pachet: pachet.id, p_tip: TIP_EXPORT_INVENTAR, p_fotografie: fotografie, p_deblocare_id: deblocareId, p_fisier_path: storagePath })
  let exportId = reg.data
  if (reg.error) {
    if (definitiva(reg.error)) {
      // refuz cert: nimic înregistrat → fișierul urcat e orfan și se poate scoate (L02: doar după rezultat dovedit)
      await scoate()
      if (String(reg.error.code) === '40001') return { ok: false, surseSchimbate: true, eroare: 'Sursele s-au schimbat — redeschide fereastra de export.' }
      return { ok: false, eroare: 'Exportul a fost refuzat: ' + mesaj(reg.error) }
    }
    // rețea / 5xx = necunoscut (L05): fișierul rămâne; recitesc dacă exportul a ajuns totuși în BD (calea e unică)
    const u = await sb.from('sud_exporturi').select('id').eq('pachet_id', pachet.id).eq('fisier_path', storagePath).limit(1)
    if (!u.error && u.data?.length) exportId = u.data[0].id
    else return { ok: false, eroare: 'Înregistrarea exportului nu s-a putut confirma (' + mesaj(reg.error) + '). Verifică istoricul înainte de a reîncerca.' }
  }

  // 5. istoricul documentelor pachetului
  let avertisment
  const { data: auth } = await sb.auth.getUser()
  const nr = evaluare.randuri.length
  const ins = await sb.from('executie_pachete_documente').insert({
    pachet_id: pachet.id, tip_document: TIP_DOCUMENT_INVENTAR, fisier_path: storagePath, fisier_nume: nume,
    fisier_size_bytes: bytes.length, mime_type: MIME_XLSX,
    observatii: `${OBSERVATII_INVENTAR}${incomplet ? ' — cu deblocare MP' : ''}: ${nr} suduri`,
    uploadat_de: auth?.user?.id || null,
  })
  if (ins.error) avertisment = 'Exportul e înregistrat, dar rândul din istoric n-a fost scris (' + mesaj(ins.error) + ')'
  return { ok: true, bytes, nume, storagePath, exportId, avertisment }
}
