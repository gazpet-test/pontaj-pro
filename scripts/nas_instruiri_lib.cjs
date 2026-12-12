'use strict'
// nas_instruiri_lib.cjs — logica (fără rețea, cu fs injectat) a workerului NAS „Instruiri zilnice” (E4): copiază PDF-ul dosarelor confirmate / trimise în
// <NAS_BASE>/<folder proiect>/instruiri zilnice/. Model: nas_sync_corespondenta.js. Testată cu vitest (src/nasInstruiriLib.test.js). Planul / fișa a–e: docs/executie/INSTRUIRI_E4.md.
const path = require('path')
const crypto = require('crypto')

const SUBFOLDER = 'instruiri zilnice'
const MAX_PDF = 10 * 1024 * 1024
const LOCK_VECHI_MS = 10 * 60 * 1000
// aceeași formă ca CHECK-ul instruiri_setari_folder_nas_ck din 20270226a: un singur nivel, fără separatori / „..”
const FOLDER_OK = /^[A-Za-z0-9ĂÂÎȘȚăâîșț][A-Za-z0-9ĂÂÎȘȚăâîșț ._()+&,-]*$/
const folderOk = f => typeof f === 'string' && f.length >= 1 && f.length <= 120 && f === f.trim() && FOLDER_OK.test(f) && !f.includes('..')
const caleOk = (proiectId, data, cale) => Number.isInteger(Number(proiectId)) && /^\d{4}-\d{2}-\d{2}$/.test(String(data)) && typeof cale === 'string'
  && new RegExp(`^${Number(proiectId)}/instruiri/${data}/instruiri_${data}_[a-z0-9]+\\.pdf$`).test(cale)
const pdfValid = b => Buffer.isBuffer(b) && b.length > 100 && b.length <= MAX_PDF && b.subarray(0, 5).toString('latin1') === '%PDF-'
const sha = b => crypto.createHash('sha256').update(b).digest('hex')
const numeFisier = (data, ziId, sufix = false) => `instruiri_zilnice_${data}${sufix ? '_' + Number(ziId) : ''}.pdf`

// calea fizică + verificarea că rămâne în NAS_BASE (fără traversare); folderul proiectului TREBUIE să existe deja (nu se creează foldere de proiect din greșeală)
function caleFizica(base, folder, fisier) {
  if (!folderOk(folder)) return null
  const b = path.resolve(base), dirProiect = path.resolve(b, folder), dir = path.resolve(dirProiect, SUBFOLDER), f = path.resolve(dir, fisier)
  if (path.dirname(dirProiect) !== b || path.dirname(dir) !== dirProiect || path.dirname(f) !== dir || !/^instruiri_zilnice_\d{4}-\d{2}-\d{2}(_\d+)?\.pdf$/.test(path.basename(f))) return null
  return { dirProiect, dir, fisier: f, relativ: `${path.basename(b)}/${folder}/${SUBFOLDER}/${fisier}` }
}

// lock pe DESTINAȚIE (folder + dată: toate dosarele care scriu același fișier folosesc același lock), cu PROPRIETAR: conținutul lock-ului = un token unic; creare EXCLUSIVĂ („wx”);
// un lock mai vechi de 10 minute (proces mort) se preia ATOMIC (rename într-un nume unic: din doi preluători câștigă unul), iar eliberarea șterge DOAR lock-ul cu tokenul propriu
function ia(fs, lock, token, acum) {
  for (let i = 0; i < 2; i++) {
    try { fs.writeFileSync(lock, token, { flag: 'wx' }); return true } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e
      let vechi = false
      try { vechi = acum() - fs.statSync(lock).mtimeMs > LOCK_VECHI_MS } catch { vechi = false }
      if (!vechi) return false
      const mort = `${lock}.vechi.${token}`
      try { fs.renameSync(lock, mort) } catch { return false }
      try { fs.unlinkSync(mort) } catch { /* ignorat */ }
    }
  }
  return false
}
function elibereaza(fs, lock, token) {
  try { if (String(fs.readFileSync(lock)) === token) fs.unlinkSync(lock) } catch { /* lock deja sters sau al altcuiva */ }
}
// publică fișierul FĂRĂ suprascriere: link dur din temporar (EEXIST dacă ținta există), cu rezervă copyFile EXCL pe volume fără link-uri dure
function publica(fs, tmp, tinta) {
  try { fs.linkSync(tmp, tinta) } catch (e) {
    if (e && e.code === 'EEXIST') throw e
    fs.copyFileSync(tmp, tinta, fs.constants.COPYFILE_EXCL)
  }
}

// rows = rezultatul fn_instruiri_nas_de_facut; rpc(nume,args) → {data,error}; descarca(cale) → Buffer; fs = { existsSync, mkdirSync, readFileSync, writeFileSync, linkSync, copyFileSync, constants, renameSync, statSync, unlinkSync }
async function proceseaza({ rows, rpc, descarca, fs, base, dryRun = false, log = () => {}, acum = () => Date.now(), sufixTmp = () => crypto.randomBytes(4).toString('hex') }) {
  const rez = { copiate: 0, sarite: 0, esuate: 0 }
  const esec = async (z, motiv) => {   // notează încercarea (rotația cozii) și motivul; eșecul notării nu oprește bucla
    if (dryRun) return
    try { const r = await rpc('fn_instruiri_nas_esec', { p_zi: z.zi_id, p_eroare: motiv }); if (r && r.error) log(`  (nu am putut nota esecul #${z.zi_id}: ${r.error.message || r.error})`) } catch (e) { log(`  (nu am putut nota esecul #${z.zi_id}: ${e.message})`) }
  }
  for (const z of rows) {
    let lock = null, token = null
    try {
      if (!z.cale_ok || !caleOk(z.proiect_id, z.data, z.pdf_path)) { log(`skip #${z.zi_id}: calea PDF invalida`); await esec(z, 'calea PDF invalida'); rez.sarite++; continue }
      if (!z.folder_nas) { log(`skip #${z.zi_id}: proiectul ${z.proiect_id} nu are folder_nas (nu se ghiceste folderul)`); rez.sarite++; continue }
      let c = caleFizica(base, z.folder_nas, numeFisier(z.data, z.zi_id))
      if (!c) { log(`skip #${z.zi_id}: folder_nas invalid`); await esec(z, 'folder_nas invalid'); rez.sarite++; continue }
      if (!fs.existsSync(c.dirProiect) || !fs.statSync(c.dirProiect).isDirectory()) { log(`skip #${z.zi_id}: folderul proiectului nu exista pe NAS: ${z.folder_nas}`); await esec(z, 'folderul proiectului nu exista pe NAS'); rez.sarite++; continue }
      const bytes = await descarca(z.pdf_path)
      if (!pdfValid(bytes)) throw new Error('PDF lipsa / prea mare / nu e PDF')
      if (dryRun) { log(`[DRY] as scrie ${c.relativ}`); rez.copiate++; continue }
      fs.mkdirSync(c.dir, { recursive: true })   // doar subfolderul „instruiri zilnice” se creeaza daca lipseste
      lock = path.join(c.dir, `.instruiri_${z.data}.lock`)   // pe destinatie (folder + data), nu pe dosar
      token = `${process.pid}-${Date.now()}-${sufixTmp()}`
      if (!ia(fs, lock, token, acum)) { lock = null; log(`skip #${z.zi_id}: alta instanta scrie in aceeasi destinatie`); rez.sarite++; continue }
      // sub lock: destinatia se (re)evalueaza; alt continut sub acelasi nume => nu se suprascrie, sufix cu id-ul dosarului
      if (fs.existsSync(c.fisier) && sha(fs.readFileSync(c.fisier)) !== sha(bytes)) c = caleFizica(base, z.folder_nas, numeFisier(z.data, z.zi_id, true))
      if (!fs.existsSync(c.fisier)) {
        const tmp = `${c.fisier}.${sufixTmp()}.tmp`
        fs.writeFileSync(tmp, bytes)
        try { publica(fs, tmp, c.fisier) }
        catch (e) { if (!(e && e.code === 'EEXIST') || sha(fs.readFileSync(c.fisier)) !== sha(bytes)) throw e.code === 'EEXIST' ? new Error('fisierul tinta a aparut intre timp cu alt continut (nu se suprascrie)') : e }
        finally { try { fs.unlinkSync(tmp) } catch { /* temporar deja sters */ } }
      } else if (sha(fs.readFileSync(c.fisier)) !== sha(bytes)) {
        throw new Error('fisierul tinta exista cu alt continut (nu se suprascrie)')
      }
      const r = await rpc('fn_instruiri_nas_marcheaza', { p_zi: z.zi_id, p_pdf_path: z.pdf_path, p_nas_path: c.relativ })
      if (r.error) throw new Error('marcare: ' + (r.error.message || r.error))
      if (r.data !== true) throw new Error('marcare respinsa (dosarul nu mai e eligibil, e deja marcat sau PDF-ul s-a schimbat)')
      log(`ok #${z.zi_id} ${c.relativ}`); rez.copiate++
    } catch (e) { log(`ESEC #${z.zi_id}: ${e.message}`); await esec(z, e.message); rez.esuate++ }
    finally { if (lock) elibereaza(fs, lock, token) }
  }
  return rez
}
module.exports = { SUBFOLDER, MAX_PDF, folderOk, caleOk, pdfValid, numeFisier, caleFizica, proceseaza }
